# Madhu G C — Portfolio Website

Personal portfolio built with React, TypeScript, Tailwind CSS, Framer Motion, Lucide Icons, jsPDF, and Express.

## Local Setup

**Requirements:** Node.js 20.19 or newer and npm.

1. Install dependencies:
   ```bash
   npm install
   ```

2. Run the development server:
   ```bash
   npm run dev
   ```

3. Build the frontend for production:
   ```bash
   npm run build
   ```

4. Run the production Express server (after building). Set `NODE_ENV=production` first:
   - Windows PowerShell: `$env:NODE_ENV="production"; npm start`
   - macOS/Linux: `NODE_ENV=production npm start`

The contact form posts to `/api/contact`. Deploy this project to a Node.js host that runs `npm start` if you want message storage and optional Resend email forwarding. A static-only host can serve the built pages, but it will not run the Express contact API.

## Editing Portfolio Content

All profile details, education timeline, technical skills, areas of interest, and project descriptions are organized in `src/data/portfolioData.ts`.
Add verified LinkedIn, GitHub, or repository URLs in `src/data/portfolioData.ts` when ready.

## Contact Form Email Forwarding (Optional)

By default, inquiries submitted via `POST /api/contact` are validated and saved locally in `data/contact-messages.jsonl`.
To also forward submissions via Resend, configure `RESEND_API_KEY` and `CONTACT_RECIPIENT_EMAIL` in your `.env` file (see `.env.example`).
