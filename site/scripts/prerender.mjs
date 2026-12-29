import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  cityPrerenderDirName,
  cityPrerenderDirNames,
  fetchBoatsForSeo,
  fetchSeoCities,
  getApiBase,
  getPrerenderRoutes,
  getSiteOrigin,
  loadBuildEnv,
} from './seo-routes.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const siteRoot = join(__dirname, '..')
const distDir = join(siteRoot, 'dist')
const routesFile = join(siteRoot, 'public', 'prerender-routes.json')

const BLOCKED_HOST_FRAGMENTS = ['mc.yandex.ru', 'api-maps.yandex', 'yandex.net/maps']

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function loadPrerenderDeps() {
  try {
    const [puppeteerMod, sirvMod] = await Promise.all([import('puppeteer'), import('sirv')])
    return {
      puppeteer: puppeteerMod.default,
      sirv: sirvMod.default,
    }
  } catch (err) {
    const missing = String(err?.message || err)
    if (missing.includes('puppeteer') || missing.includes('sirv')) {
      console.warn('Prerender skipped: devDependencies not installed (puppeteer/sirv).')
      console.warn('  Full SEO HTML: npm install && npm run build')
      console.warn('  Or on server:    npm run build:no-prerender  (SPA only, no static HTML for bots)')
      return null
    }
    throw err
  }
}

function cityFromRoute(route) {
  const m = String(route).match(/[?&]city=([^&]+)/)
  if (!m) return ''
  try {
    return decodeURIComponent(m[1].replace(/\+/g, ' ')).trim()
  } catch {
    return ''
  }
}

function routeToOutPath(route) {
  if (route === '/') return join(distDir, 'index.html')
  const city = cityFromRoute(route)
  if (city) {
    const dir = cityPrerenderDirName(city)
    if (dir) return join(distDir, 'boats', 'by-city', dir, 'index.html')
  }
  const clean = route.replace(/^\//, '').replace(/\?.*$/, '')
  return join(distDir, clean, 'index.html')
}

function waitSelectorForRoute(route) {
  if (route === '/') return '.lp-heroTitle, .pm-hero'
  if (route === '/boats' || cityFromRoute(route)) return '.bs-resultsTitle, .bs-page'
  if (route.startsWith('/boats/')) return '.bd-c06Gallery__heroTitle, .bd-c06Hero__title, .bd-heroBs__title, h1'
  if (route === '/owners') return '.owner-page__title, h1'
  if (route === '/about') return '.about-page__title, h1'
  if (route === '/privacy' || route === '/terms' || route === '/faq') return 'main'
  if (route === '/sitemap') return '.sitemap-page__nav, h1'
  if (route === '/__nginx_404__') return '.bd-error h1, .bd-error'
  return '#root .app-outlet'
}

function startStaticServer(port, spaIndexPath, sirv) {
  return new Promise((resolve, reject) => {
    const serve = sirv(distDir, { dev: false })
    const server = http.createServer((req, res) => {
      serve(req, res, () => {
        const url = req.url?.split('?')[0] || '/'
        if (url.includes('.') && !url.endsWith('/')) {
          res.statusCode = 404
          res.end('Not found')
          return
        }
        const stream = readFileSync(spaIndexPath)
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.end(stream)
      })
    })
    server.on('error', reject)
    server.listen(port, '127.0.0.1', () => resolve(server))
  })
}

function normalizePrerenderHtml(html, localOrigin, publicOrigin) {
  return html.split(localOrigin).join(publicOrigin)
}

function printChromeDepsHint() {
  console.warn('')
  console.warn('Prerender skipped: Chrome (Puppeteer) не запустился на этом сервере.')
  console.warn('Варианты:')
  console.warn('  1) Один раз установить библиотеки Chrome:')
  console.warn('     sudo bash scripts/install-chrome-deps.sh')
  console.warn('     npm run build')
  console.warn('  2) Сборка без пререндера (sitemap + SPA всё равно соберутся):')
  console.warn('     npm run build:no-prerender')
  console.warn('  3) npm run build на ПК (Windows/macOS) и залить dist/ на сервер.')
  console.warn('')
}

async function launchBrowser(puppeteer) {
  try {
    return await puppeteer.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    })
  } catch (err) {
    console.warn(String(err?.message || err))
    printChromeDepsHint()
    return null
  }
}

async function loadRoutes(env) {
  if (existsSync(routesFile)) {
    try {
      const parsed = JSON.parse(readFileSync(routesFile, 'utf8'))
      if (Array.isArray(parsed) && parsed.length > 0) return parsed
    } catch {
      /* fall through */
    }
  }

  const apiBase = getApiBase(env)
  let boats = []
  try {
    boats = await fetchBoatsForSeo(apiBase)
  } catch (err) {
    console.warn(`Prerender: could not fetch boats (${err.message})`)
  }
  let cities = []
  try {
    cities = await fetchSeoCities(apiBase, boats)
  } catch {
    cities = []
  }
  return getPrerenderRoutes(boats, cities)
}

async function main() {
  const env = loadBuildEnv()
  if (env.SKIP_PRERENDER === '1' || env.SKIP_PRERENDER === 'true') {
    console.log('SKIP_PRERENDER is set — prerender skipped')
    return
  }

  const deps = await loadPrerenderDeps()
  if (!deps) return

  const { puppeteer, sirv } = deps

  if (!existsSync(distDir)) {
    console.error('dist/ not found — run vite build first')
    process.exit(1)
  }

  const spaIndexPath = join(distDir, 'index.html')
  if (!existsSync(spaIndexPath)) {
    console.error('dist/index.html not found — run vite build first')
    process.exit(1)
  }

  const routes = await loadRoutes(env)
  const port = Number(env.PRERENDER_PORT) || 4173
  const publicOrigin = getSiteOrigin(env)
  const localOrigin = `http://127.0.0.1:${port}`
  const server = await startStaticServer(port, spaIndexPath, sirv)

  const browser = await launchBrowser(puppeteer)
  if (!browser) {
    await new Promise((resolve) => server.close(resolve))
    return
  }

  try {
    for (const route of routes) {
      const outPath = routeToOutPath(route)
      // Карточки уже пишет inject-static-seo. Puppeteer на сервере часто ловит
      // «Катер не найден» и ждёт H1 по 20 с — это и тормозит сборку.
      if (/^\/boats\/[^?]/.test(route) && existsSync(outPath)) {
        console.log(`Prerender skip (inject): ${route}`)
        continue
      }

      const url = `${localOrigin}${route}`
      const selector = waitSelectorForRoute(route)
      console.log(`Prerender: ${route}`)

      const page = await browser.newPage()
      await page.setRequestInterception(true)
      page.on('request', (req) => {
        const reqUrl = req.url()
        if (BLOCKED_HOST_FRAGMENTS.some((frag) => reqUrl.includes(frag))) {
          req.abort()
          return
        }
        req.continue()
      })

      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 })
        try {
          await page.waitForSelector(selector, { timeout: 8000 })
        } catch {
          console.warn(`  timeout waiting for ${selector}`)
        }
        await page.waitForSelector('#root .app-outlet', { timeout: 4000 }).catch(() => {})
        const cityName = cityFromRoute(route)
        if (cityName) {
          try {
            await page.waitForFunction(
              (city) => document.title.includes(city) || document.querySelector('h1')?.textContent?.includes(city),
              { timeout: 8000 },
              cityName,
            )
          } catch {
            console.warn(`  timeout waiting for city title «${cityName}»`)
          }
        }
        if (route.startsWith('/boats/')) {
          try {
            await page.waitForFunction(
              () => {
                const h1 = document.querySelector(
                  'h1.bd-c06Gallery__heroTitle, h1.bd-c06Hero__title, h1.bd-heroBs__title, h1.bd-appTitle',
                )
                const text = h1?.textContent?.trim() || ''
                return text.length > 2 && !/не найден/i.test(text)
              },
              { timeout: 8000 },
            )
          } catch {
            console.warn('  timeout waiting for boat H1 text')
          }
        }
        await sleep(250)

        const hasContent = await page.evaluate(
          () => document.querySelector('#root .app-outlet')?.children.length > 0,
        )
        if (!hasContent) {
          console.warn(`  skip ${route}: empty #root`)
          continue
        }

        const looksMissing = await page.evaluate(() => {
          const title = document.title || ''
          const h1 = document.querySelector('h1')?.textContent || ''
          return /не найден/i.test(title) || /не найден/i.test(h1)
        })
        if (looksMissing && (route.startsWith('/boats/') || cityFromRoute(route))) {
          console.warn(`  skip ${route}: not-found page, keep inject HTML`)
          continue
        }

        let html = await page.evaluate(() => document.documentElement.outerHTML)
        html = normalizePrerenderHtml(html, localOrigin, publicOrigin)

        const htmlDoc = `<!DOCTYPE html>\n${html}\n`
        const city = cityFromRoute(route)
        if (city) {
          for (const dir of cityPrerenderDirNames(city)) {
            const p = join(distDir, 'boats', 'by-city', dir, 'index.html')
            mkdirSync(dirname(p), { recursive: true })
            writeFileSync(p, htmlDoc, 'utf8')
          }
        } else {
          const outPath = routeToOutPath(route)
          mkdirSync(dirname(outPath), { recursive: true })
          writeFileSync(outPath, htmlDoc, 'utf8')
        }
      } finally {
        await page.close()
      }
    }

    {
      const route = '/__nginx_404__'
      const url = `${localOrigin}${route}`
      console.log('Prerender: /404.html')
      const page = await browser.newPage()
      await page.setRequestInterception(true)
      page.on('request', (req) => {
        const reqUrl = req.url()
        if (BLOCKED_HOST_FRAGMENTS.some((frag) => reqUrl.includes(frag))) {
          req.abort()
          return
        }
        req.continue()
      })
      try {
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 })
        await page.waitForSelector(waitSelectorForRoute(route), { timeout: 8000 }).catch(() => {
          console.warn('  timeout waiting for .bd-error')
        })
        await sleep(250)
        const hasError = await page.evaluate(() => Boolean(document.querySelector('.bd-error h1')))
        if (hasError) {
          let html = await page.evaluate(() => document.documentElement.outerHTML)
          html = normalizePrerenderHtml(html, localOrigin, publicOrigin)
          writeFileSync(join(distDir, '404.html'), `<!DOCTYPE html>\n${html}\n`, 'utf8')
        } else {
          console.warn('  skip 404.html: .bd-error not found')
        }
      } finally {
        await page.close()
      }
    }

    console.log(`Prerender complete: ${routes.length} routes + 404.html`)
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
