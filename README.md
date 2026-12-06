# 30-day-challenge-

Personal 30-Day Reset checklist, realistic ruled Bangla & English diary, and minimal progress tracker backed by Neon PostgreSQL + Prisma.

## Stack
- Next.js (App Router) + TypeScript
- Tailwind CSS + Framer Motion + Lucide icons
- Prisma ORM + Neon PostgreSQL

## Setup
1. Create a `.env` file with your PostgreSQL connection string:
   ```env
   DATABASE_URL="postgresql://..."
   ```
2. Install dependencies and push the schema:
   ```bash
   npm install
   npx prisma db push
   ```
3. Run locally:
   ```bash
   npm run dev
   ```
