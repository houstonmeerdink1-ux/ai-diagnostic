// Vite dev-server middleware: POST /api/scrape { url }
// Fetches the page server-side (no CORS) and returns clean text + metadata.
// Production: same logic lives in api/scrape.js (Vercel Edge Function).

import * as cheerio from 'cheerio'

export async function scrapeMiddleware(req, res) {
  if (req.method !== 'POST') {
    res.statusCode = 405
    res.end('Method not allowed')
    return
  }

  let body = ''
  req.on('data', chunk => { body += chunk })
  req.on('end', async () => {
    try {
      const { url } = JSON.parse(body)
      if (!url) throw new Error('No URL provided')

      const result = await scrapeUrl(url)
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(result))
    } catch (err) {
      res.statusCode = 500
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ error: err.message }))
    }
  })
}

export async function scrapeUrl(rawUrl) {
  // Normalize URL
  let url = rawUrl.trim()
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url

  const response = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; AI-Diagnostic-Bot/1.0)',
      'Accept': 'text/html,application/xhtml+xml',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(10000),
  })

  if (!response.ok) throw new Error(`Fetch failed: ${response.status}`)

  const html = await response.text()
  const $ = cheerio.load(html)

  // Remove noise
  $('script, style, nav, footer, noscript, iframe, svg, img').remove()

  const title = $('title').text().trim()
  const metaDesc = $('meta[name="description"]').attr('content') || ''
  const metaKeywords = $('meta[name="keywords"]').attr('content') || ''

  // Pull structured content
  const headings = []
  $('h1, h2, h3').each((_, el) => {
    const text = $(el).text().trim()
    if (text.length > 2 && text.length < 200) headings.push(text)
  })

  // Body text — grab meaningful paragraphs
  const paragraphs = []
  $('p, li').each((_, el) => {
    const text = $(el).text().trim()
    if (text.length > 30 && text.length < 600) paragraphs.push(text)
  })

  // Detect existing tools/tech from common patterns
  const fullHtml = html.toLowerCase()
  const toolSignals = detectTools(fullHtml)

  // Combine into a clean summary (cap at ~3000 chars for the AI call)
  const bodyText = [
    ...headings.slice(0, 15),
    ...paragraphs.slice(0, 30),
  ].join('\n').slice(0, 3000)

  return {
    url,
    title,
    metaDesc,
    metaKeywords,
    bodyText,
    toolSignals,
    scraped: true,
  }
}

function detectTools(html) {
  const signals = []
  const checks = [
    ['jobber', 'Jobber (field service management)'],
    ['servicetitan', 'ServiceTitan (field service)'],
    ['housecallpro', 'Housecall Pro (field service)'],
    ['hubspot', 'HubSpot (CRM/marketing)'],
    ['salesforce', 'Salesforce (CRM)'],
    ['podium', 'Podium (reviews/messaging)'],
    ['yelp', 'Yelp (reviews)'],
    ['google-analytics', 'Google Analytics'],
    ['gtag', 'Google Analytics'],
    ['intercom', 'Intercom (support chat)'],
    ['drift', 'Drift (chat)'],
    ['zendesk', 'Zendesk (support)'],
    ['quickbooks', 'QuickBooks (accounting)'],
    ['stripe', 'Stripe (payments)'],
    ['square', 'Square (payments)'],
    ['calendly', 'Calendly (scheduling)'],
    ['acuityscheduling', 'Acuity Scheduling'],
    ['mailchimp', 'Mailchimp (email marketing)'],
    ['constant contact', 'Constant Contact (email)'],
    ['monday.com', 'Monday.com (project management)'],
    ['asana', 'Asana (project management)'],
    ['zapier', 'Zapier (automation)'],
  ]
  for (const [pattern, label] of checks) {
    if (html.includes(pattern)) signals.push(label)
  }
  return signals
}
