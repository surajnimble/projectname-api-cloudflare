# Cloudflare par deploy (Worker + Container)

Ye API Express + Prisma + PostgreSQL + Redis par bani hai, isliye normal Worker mein nahi chalegi.
Setup: **Worker** (front door) -> **Container** (Express app, Docker image) -> **external Postgres / Redis**.

## Pehle ye chahiye
1. Cloudflare **Workers Paid plan** ($5/month). Containers free plan par nahi chalte.
2. **PostgreSQL** (Neon, Supabase, etc.). Cloudflare Postgres host nahi karta.
3. **Redis** (Upstash, etc.) sirf tab jab queues/workers on karne ho. Shuru mein optional.

## Setup (Git se)
1. Is repo ko GitHub par push karo.
2. Dashboard -> Workers & Pages -> Worker `projectname-api` -> Settings -> Builds
   - Deploy command: `npx wrangler deploy`
   - Build command: khaali
3. Settings -> **Variables and Secrets** -> in cheezon ko type **Secret** se add karo:

| Name | Value |
|---|---|
| `DATABASE_URL` | Postgres ka **direct** connection string (pooled/pgbouncer nahi, migration ke liye) |
| `JWT_ACCESS_SECRET` | lamba random string |
| `JWT_REFRESH_SECRET` | alag lamba random string |
| `SUPER_ADMIN_EMAIL` | admin ka email |
| `SUPER_ADMIN_PASSWORD` | strong password |
| `CORS_ORIGINS` | `https://tumhara-frontend.com` (comma separated, `*` nahi) |

Random secret: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

Optional (jab chahiye): `REDIS_URL`, `SMTP_HOST/USER/PASS`, `MAIL_FROM_EMAIL`, `CLOUDINARY_*`, `RAZORPAY_*`, `STRIPE_*`, `PUBLIC_API_URL`.

4. Push karo. Pehla build 5-10 minute le sakta hai (Docker image banti hai). Phir kuch minute container provision hone mein lagte hain.

## Pehli baar: super admin seed
Migrations container start par apne aap chalti hain. Super admin aur settings ke liye seed ek baar apne laptop se chalao:
```bash
npm install
DATABASE_URL="<same direct url>" SUPER_ADMIN_EMAIL="..." SUPER_ADMIN_PASSWORD="..." npm run seed
```

## Test
```bash
curl https://projectname-api.<subdomain>.workers.dev/__worker/health      # Worker (container nahi jagata)
curl https://projectname-api.<subdomain>.workers.dev/api/v1/health        # Express (container start hoga)
curl https://projectname-api.<subdomain>.workers.dev/api/v1/health/db     # Database connection
```
Pehli request mein container start hone ke karan 10-60 second lag sakte hain.

## Settings (wrangler.jsonc ke `vars`)
| Var | Matlab |
|---|---|
| `CONTAINER_INSTANCE` | `lite`, `basic` (1 GiB, default), `standard-1` (4 GiB) ... Slow/crash ho to `standard-1` karo |
| `CONTAINER_SLEEP_MINUTES` | Kitni der request na aaye to container so jaye (default 60, max 360) |
| `RUN_MIGRATIONS` | `false` karo to start par migration nahi chalegi |
| `QUEUE_ENABLED` / `WORKER_ENABLED` | `REDIS_URL` set karne ke baad `true` karo |
| `OTP_REQUIRED` | Abhi `false` hai taaki bina SMTP/SMS ke boot ho. Email/SMS provider lagane ke baad `true` karo |

Dhyan: `wrangler.jsonc` ke `vars` har deploy par dashboard ke **Text** variables ko overwrite karte hain. Isliye secrets hamesha type **Secret** rakho.

## Limitations (zaroor padho)
- Container inactivity ke baad sleep ho jata hai. Sote waqt cron jobs aur BullMQ workers nahi chalte. Background jobs 24/7 chahiye to `CONTAINER_SLEEP_MINUTES=360` karo aur Worker mein cron trigger se ping lagao, ya Render/Railway jaisa always-on host use karo.
- Container ki disk temporary hai. `uploads/` aur `pglite-data` restart par chale jate hain. Files Cloudinary par jaati hain, ye theek hai.
- Socket.IO WebSocket ke saath chalna chahiye, par ise deploy ke baad test karo.
- Cost: container sirf active time ka billing karta hai. `basic` 24/7 chale to approx $6-7/month, `standard-1` approx $28/month (Cloudflare pricing page ke hisaab se). Included usage Paid plan mein shamil hai.

## Local test
Docker chalu rakho, phir:
```bash
npm install
npx wrangler dev
```
