// Vercel serverless function: exposes the Google Maps browser key at runtime
// so it never has to be committed. Set GOOGLE_MAPS_KEY in Vercel's
// Project Settings → Environment Variables.
export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ mapsKey: process.env.GOOGLE_MAPS_KEY ?? null });
}
