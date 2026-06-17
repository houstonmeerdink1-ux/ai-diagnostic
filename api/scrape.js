// Vercel Serverless Function — mirrors the Vite dev middleware
import * as cheerio from 'cheerio'
import { scrapeUrl } from '../src/server/scrape.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  try {
    const { url } = req.body
    if (!url) return res.status(400).json({ error: 'No URL provided' })
    const result = await scrapeUrl(url)
    return res.status(200).json(result)
  } catch (err) {
    return res.status(500).json({ error: err.message })
  }
}
