import { PLATFORM_PAYMENT_NOTE } from '../constants/siteContacts.js'

const OPERATOR_NAME_RE = /кученков/i
const YACHT_TEMPLATE_RE = /все наши яхты/i

export function isOwnerOrOperatorReview(review, boat) {
  if (!review) return false
  const ownerId = boat?.owner_id != null ? Number(boat.owner_id) : NaN
  const userId = review.user_id != null ? Number(review.user_id) : NaN
  if (Number.isFinite(ownerId) && Number.isFinite(userId) && ownerId === userId) return true
  const name = String(review.user_name || '').trim()
  if (OPERATOR_NAME_RE.test(name)) return true
  const ownerName = String(boat?.owner_name || '').trim()
  if (ownerName && name && name.toLowerCase() === ownerName.toLowerCase()) return true
  return false
}

export function filterPublicReviews(reviews, boat) {
  if (!Array.isArray(reviews)) return []
  return reviews.filter((r) => !isOwnerOrOperatorReview(r, boat))
}

export function hasPublicRating(boat, reviewCount) {
  const n =
    reviewCount != null
      ? Number(reviewCount)
      : Number(boat?.reviews_count)
  const r = Number(boat?.rating)
  return n > 0 && Number.isFinite(r) && r > 0
}

export function sanitizeBoatRules(text, boat) {
  const raw = String(text || '').trim()
  if (!raw) return ''
  const type = String(boat?.type_name || boat?.type || '').toLowerCase()
  const isYacht = /яхт/.test(type)
  if (!isYacht && YACHT_TEMPLATE_RE.test(raw)) return ''
  return raw
}

export function paymentPolicyForDisplay(ownerText) {
  const owner = String(ownerText || '').trim()
  if (!owner) return PLATFORM_PAYMENT_NOTE
  if (owner.includes('ONTHEWATER не принимает')) return owner
  return `${PLATFORM_PAYMENT_NOTE}\n\nУсловия владельца: ${owner}`
}
