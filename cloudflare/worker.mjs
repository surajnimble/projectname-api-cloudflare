// Cloudflare Worker + Durable Object that runs the Express API inside a Container.
// Flow: Internet -> Worker -> ApiContainer (Durable Object) -> container (Express on :8080)
import { DurableObject } from 'cloudflare:workers'

const PORT = 8080
const HEALTH_URL = 'http://container/api/v1/health'
const MAX_SLEEP_MS = 6 * 60 * 60 * 1000 // platform maximum
const READY_ATTEMPTS = 240 // x 500ms = 2 minutes (boot + prisma migrate)
const INSTANCES = ['lite', 'basic', 'standard-1', 'standard-2', 'standard-3', 'standard-4']

export class ApiContainer extends DurableObject {
  starting
  monitoring
  lastExit

  constructor(ctx, env) {
    super(ctx, env)
    const container = ctx.container
    if (container?.running) {
      // After a Durable Object restart the container may still be running: restore timers.
      void ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(this.sleepMs()))
      this.observeExit()
    }
  }

  sleepMs() {
    const minutes = Number(this.env.CONTAINER_SLEEP_MINUTES) || 60
    return Math.min(Math.max(minutes, 1) * 60 * 1000, MAX_SLEEP_MS)
  }

  instanceType() {
    return INSTANCES.includes(this.env.CONTAINER_INSTANCE) ? this.env.CONTAINER_INSTANCE : 'basic'
  }

  // Every string var/secret on the Worker becomes an env var inside the container.
  containerEnv() {
    const out = {}
    for (const [key, value] of Object.entries(this.env)) {
      if (typeof value === 'string') out[key] = value
    }
    out.PORT = String(PORT)
    out.NODE_ENV = out.NODE_ENV || 'production'
    return out
  }

  async fetch(request) {
    this.starting ??= this.startAndWait().finally(() => {
      this.starting = undefined
    })
    await this.starting

    const url = new URL(request.url)
    url.protocol = 'http:'
    url.host = 'container'
    const forwarded = new Request(url, request)
    forwarded.headers.delete('host')
    return this.ctx.container.getTcpPort(PORT).fetch(forwarded)
  }

  async startAndWait() {
    const container = this.ctx.container
    if (!container.running) {
      this.lastExit = undefined
      container.start({
        image: container.images.base,
        instance: this.instanceType(),
        enableInternet: true, // needs outbound access to Postgres, Redis, Cloudinary, SMTP...
        env: this.containerEnv(),
      })
    }
    this.observeExit()
    await container.setInactivityTimeout(this.sleepMs())

    const port = container.getTcpPort(PORT)
    for (let attempt = 0; attempt < READY_ATTEMPTS; attempt++) {
      if (this.lastExit) {
        throw new Error(`Container exited during startup: ${this.lastExit}`)
      }
      try {
        // Any HTTP answer means Express is listening, even a non-200 one.
        const response = await port.fetch(HEALTH_URL, { signal: AbortSignal.timeout(1500) })
        await response.body?.cancel()
        return
      } catch {
        // not listening yet
      }
      await scheduler.wait(500)
    }
    throw new Error('Container did not become ready in time')
  }

  observeExit() {
    if (this.monitoring) return
    this.monitoring = this.ctx.container
      .monitor()
      .then(() => {
        this.lastExit = 'exited with code 0'
      })
      .catch((error) => {
        this.lastExit = String(error?.message || error)
        console.error('Container failed:', this.lastExit)
      })
      .finally(() => {
        this.monitoring = undefined
      })
    this.ctx.waitUntil(this.monitoring)
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)

    // Answers without starting the container: confirms the Worker itself is deployed.
    if (url.pathname === '/__worker/health') {
      return Response.json({ status: 'ok', layer: 'worker', timestamp: new Date().toISOString() })
    }

    // Express reads the client IP from X-Forwarded-For (trust proxy = 1).
    const headers = new Headers(request.headers)
    const clientIp = request.headers.get('cf-connecting-ip')
    if (clientIp) headers.set('x-forwarded-for', clientIp)
    const proxied = new Request(request, { headers })

    try {
      return await env.API_CONTAINER.getByName('main').fetch(proxied)
    } catch (error) {
      console.error('Container request failed:', error)
      return Response.json(
        {
          success: false,
          message: 'Backend is starting or unavailable. Check container logs in the Cloudflare dashboard.',
        },
        { status: 503 },
      )
    }
  },
}
