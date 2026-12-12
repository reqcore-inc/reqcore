import { Resolver } from 'node:dns/promises'

/**
 * DNS lookups for domain verification. A fresh resolver per call with a
 * short timeout: the process default resolver caches, and a check that hangs
 * for the OS default of tens of seconds would stall the settings page.
 */
const DNS_TIMEOUT_MS = 4_000

function resolver(): Resolver {
  return new Resolver({ timeout: DNS_TIMEOUT_MS, tries: 2 })
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\.+$/, '')
}

/** CNAME chain targets for `hostname`, lowercased, or `[]` when there is none. */
export async function lookupCname(hostname: string): Promise<string[]> {
  try {
    const rows = await resolver().resolveCname(hostname)
    return rows.map(normalizeName)
  }
  catch {
    return []
  }
}

/** A records for `hostname` (after following CNAMEs), or `[]`. */
export async function lookupA(hostname: string): Promise<string[]> {
  try {
    return await resolver().resolve4(hostname)
  }
  catch {
    return []
  }
}

/** TXT values at `name`, each record's chunks joined, or `[]`. */
export async function lookupTxt(name: string): Promise<string[]> {
  try {
    const rows = await resolver().resolveTxt(name)
    return rows.map((chunks) => chunks.join('').trim())
  }
  catch {
    return []
  }
}

/**
 * Whether `hostname` points at `target`: a CNAME to it (directly or via a
 * chain), or — for apex domains at hosts that flatten CNAMEs — the same set
 * of A records. The second test is what makes `example.com` verifiable at all.
 */
export async function hostPointsAt(hostname: string, target: string): Promise<boolean> {
  const wanted = normalizeName(target)
  const cnames = await lookupCname(hostname)
  if (cnames.includes(wanted)) return true

  const [hostIps, targetIps] = await Promise.all([lookupA(hostname), lookupA(wanted)])
  if (!hostIps.length || !targetIps.length) return false
  return hostIps.every((ip) => targetIps.includes(ip))
}

/** Whether a TXT record at `name` carries exactly `value`. */
export async function txtContains(name: string, value: string): Promise<boolean> {
  const rows = await lookupTxt(name)
  return rows.some((row) => row.replace(/^"|"$/g, '') === value)
}
