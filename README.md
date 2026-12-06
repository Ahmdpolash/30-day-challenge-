
# Sabr · صبر

Personal daily checklist, realistic ruled Bangla & English diary, quick notes, and 30-day cycle progress tracker backed by Neon PostgreSQL + Prisma.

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
