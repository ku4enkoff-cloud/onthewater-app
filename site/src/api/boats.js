import { API_BASE } from '../config'

function boatsUrl(query) {
  const base = API_BASE || ''
  const q = new URLSearchParams(query)
  return `${base}/boats?${q.toString()}`
}

function asList(data) {
  if (Array.isArray(data)) return data
  if (Array.isArray(data?.items)) return data.items
  return []
}

async function fetchBoatsJson(url) {
  const res = await fetch(url, { credentials: 'omit' })
  if (!res.ok) throw new Error(`boats ${res.status}`)
  const data = await res.json()
  return asList(data)
}

/**
 * Тот же запрос, что на главном экране приложения: popular + limit.
 * @see mobile/src/client/screens/SearchScreen.js fetchBoats
 */
export async function fetchPopularBoats(limit = 20) {
  const lim = Math.min(500, Math.max(1, Number(limit) || 20))
  return fetchBoatsJson(boatsUrl({ popular: 1, limit: lim }))
}

/**
 * Параметры как в mobile SearchResultsScreen fetchBoats.
 */
export async function fetchBoatsSearch(params) {
  if (params.allRegions) {
    return fetchBoatsJson(boatsUrl({ popular: 1, limit: 200 }))
  }
  if (params.region) {
    return fetchBoatsJson(boatsUrl({ region: params.region, limit: 200 }))
  }
  if (params.city) {
    return fetchBoatsJson(boatsUrl({ city: params.city, limit: 200 }))
  }
  const lat = Number(params.lat) || 55.751244
  const lng = Number(params.lng) || 37.618423
  const radius = Math.min(2500, Math.max(5, Number(params.radius) || 50))
  return fetchBoatsJson(boatsUrl({ lat, lng, radius, limit: 200 }))
}

async function fetchNameList(path, field) {
  const base = API_BASE || ''
  const res = await fetch(`${base}${path}`, { credentials: 'omit' })
  if (!res.ok) return []
  const data = await res.json()
  if (!Array.isArray(data)) return []
  return data
    .map((row) => String(row?.[field] || row || '').trim())
    .filter(Boolean)
}

export async function fetchBoatCities() {
  return fetchNameList('/boats/cities', 'city')
}

export async function fetchBoatRegions() {
  return fetchNameList('/boats/regions', 'region')
}

/** Города и регионы, где сейчас есть активные суда. */
export async function fetchLiveLocationNames() {
  const [cities, regions] = await Promise.all([fetchBoatCities(), fetchBoatRegions()])
  return [...new Set([...cities, ...regions])]
}

export async function fetchBoatTypes() {
  const base = API_BASE || ''
  const res = await fetch(`${base}/boat-types`, { credentials: 'omit' })
  if (!res.ok) return []
  const data = await res.json()
  return Array.isArray(data) ? data : []
}

export async function fetchBoatById(id) {
  const base = API_BASE || ''
  const res = await fetch(`${base}/boats/${encodeURIComponent(id)}`, { credentials: 'omit' })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`boat ${res.status}`)
  return res.json()
}

export async function fetchBoatReviews(boatId) {
  const base = API_BASE || ''
  const res = await fetch(`${base}/boats/${encodeURIComponent(boatId)}/reviews`, {
    credentials: 'omit',
  })
  if (!res.ok) return []
  const data = await res.json()
  return asList(data)
}

/**
 * Занятые интервалы на день (как в mobile BoatDetailScreen fetchBusyIntervals).
 * @param {string|number} boatId
 * @param {string} dateStr YYYY-MM-DD
 * @returns {Promise<Array<{ start: string, end: string }>>}
 */
export async function fetchBoatAvailability(boatId, dateStr) {
  const base = API_BASE || ''
  const q = new URLSearchParams({ date: String(dateStr) })
  const res = await fetch(
    `${base}/boats/${encodeURIComponent(boatId)}/availability?${q.toString()}`,
    { credentials: 'omit' },
  )
  if (!res.ok) return []
  const data = await res.json()
  return Array.isArray(data?.busy) ? data.busy : []
}

export async function createBoatReview(token, boatId, { rating, text }) {
  const base = API_BASE || ''
  const res = await fetch(`${base}/boats/${encodeURIComponent(boatId)}/reviews`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    credentials: 'omit',
    body: JSON.stringify({ rating, text }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data?.error || 'Не удалось отправить отзыв')
  return data
}
