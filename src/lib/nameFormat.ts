import type { Family, Person } from '../types';

/**
 * Returns true if the given/first name represents a real recorded name.
 * Excludes empty strings, "?", "-", "Unknown", or strings with no letters/digits.
 * Keeps people who have a valid first name even when they have no surname.
 */
export function hasValidFirstName(givenName?: string | null): boolean {
  const cleaned = (givenName || '').trim();
  if (!cleaned) return false;
  const stripped = cleaned.replace(/[?\-._\s/\\()[\]]+/g, '');
  if (stripped.length === 0) return false;
  const lower = cleaned.toLowerCase();
  if (lower === 'unknown' || lower === 'unnamed' || lower === 'living' || lower === 'private' || lower === 'n/a') {
    return false;
  }
  return true;
}

/**
 * Cleans a surname so placeholder values like "?" or "Unknown" become empty.
 */
export function cleanSurnamePlaceholder(raw?: string | null): string {
  const cleaned = (raw || '').trim();
  if (!cleaned) return '';
  const stripped = cleaned.replace(/[?\-._\s/\\()[\]]+/g, '');
  if (stripped.length === 0) return '';
  const lower = cleaned.toLowerCase();
  if (lower === 'unknown' || lower === 'n/a') return '';
  return cleaned;
}

/**
 * Converts a name part so only the first letter of each word/segment is capitalized
 * and all remaining letters are lowercase (handles spaces, hyphens, and apostrophes).
 * Example: "JOHN SMITH" -> "John Smith", "mARY-aNNE o'bRIEN" -> "Mary-Anne O'Brien"
 */
export function formatNameCapitalization(raw?: string | null): string {
  const cleaned = (raw || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  return cleaned
    .toLowerCase()
    .replace(/(^|[\s\-'(])([a-z\u00C0-\u024F])/g, (_match, prefix: string, ch: string) => {
      return `${prefix}${ch.toUpperCase()}`;
    });
}

/**
 * Normalizes given name, surname, and fullName consistently.
 */
export function normalizePersonName(
  rawGiven?: string | null,
  rawSurname?: string | null
): { givenName: string; surname: string; fullName: string } {
  const givenName = formatNameCapitalization(rawGiven);
  const surname = formatNameCapitalization(cleanSurnamePlaceholder(rawSurname));
  const fullName = [givenName, surname].filter(Boolean).join(' ').trim();
  return { givenName, surname, fullName };
}

/**
 * Returns true for event types that duplicate core GEDCOM marriage records
 * and should be ignored inside custom individual event lists.
 */
export function isIgnoredMarriageEventType(rawType?: string | null): boolean {
  const t = (rawType || '').trim().toLowerCase().replace(/[:.\s]+$/, '');
  return t === 'marr' || t === 'marriage' || t === 'marr.' || t === 'married';
}

/**
 * Finds the default person to center the family tree on.
 * Prioritizes Raphael (Rafi) Hambling, then any Raphael Hambling / Rafi Hambling,
 * then fallbackId, then the first individual in the archive.
 */
export function findDefaultFocusPersonId(people: Person[], fallbackId?: string): string {
  if (people.length === 0) return '';

  const exactRafi = people.find((p) => {
    const fn = p.fullName.toLowerCase();
    const gn = p.givenName.toLowerCase();
    const sn = p.surname.toLowerCase();
    return sn.includes('hambling') && (fn.includes('raphael') || gn.includes('raphael')) && (fn.includes('rafi') || gn.includes('rafi'));
  });
  if (exactRafi) return exactRafi.id;

  const raphaelHambling = people.find((p) => {
    const fn = p.fullName.toLowerCase();
    const sn = p.surname.toLowerCase();
    return sn.includes('hambling') && fn.includes('raphael');
  });
  if (raphaelHambling) return raphaelHambling.id;

  const rafiHambling = people.find((p) => {
    const fn = p.fullName.toLowerCase();
    const sn = p.surname.toLowerCase();
    return sn.includes('hambling') && fn.includes('rafi');
  });
  if (rafiHambling) return rafiHambling.id;

  if (fallbackId && people.some((p) => p.id === fallbackId)) return fallbackId;
  return people[0].id;
}

/**
 * Keeps only individuals connected (by any chain of marriage, birth, or sibling links)
 * to the main family tree (largest connected component). Drops isolated or disconnected records.
 */
export function filterToMainFamily(
  people: Person[],
  families: Family[],
  preferredPersonId?: string
): { people: Person[]; families: Family[] } {
  if (people.length <= 1) return { people, families };

  const validIds = new Set(people.map((p) => p.id));
  const adj = new Map<string, Set<string>>();
  for (const p of people) adj.set(p.id, new Set());

  const connect = (a?: string, b?: string) => {
    if (!a || !b || a === b || !validIds.has(a) || !validIds.has(b)) return;
    adj.get(a)!.add(b);
    adj.get(b)!.add(a);
  };

  for (const f of families) {
    connect(f.husbandId, f.wifeId);
    for (const cid of f.childIds || []) {
      connect(f.husbandId, cid);
      connect(f.wifeId, cid);
    }
    for (let i = 1; i < (f.childIds || []).length; i++) {
      connect(f.childIds[0], f.childIds[i]);
    }
  }

  const visited = new Set<string>();
  let mainIds = new Set<string>();

  for (const p of people) {
    if (visited.has(p.id)) continue;
    const comp = new Set<string>();
    const queue = [p.id];
    visited.add(p.id);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      comp.add(curr);
      for (const next of adj.get(curr) || []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }

    const isLarger = comp.size > mainIds.size;
    const isTieWithPreferred =
      comp.size === mainIds.size && preferredPersonId !== undefined && comp.has(preferredPersonId);
    if (isLarger || isTieWithPreferred) {
      mainIds = comp;
    }
  }

  if (mainIds.size === people.length) {
    return { people, families };
  }

  const keptFamilies: Family[] = [];
  const keptFamilyIds = new Set<string>();

  for (const f of families) {
    const husbandId = f.husbandId && mainIds.has(f.husbandId) ? f.husbandId : '';
    const wifeId = f.wifeId && mainIds.has(f.wifeId) ? f.wifeId : '';
    const childIds = (f.childIds || []).filter((cid) => mainIds.has(cid));
    if (husbandId || wifeId || childIds.length > 0) {
      keptFamilyIds.add(f.id);
      keptFamilies.push({ ...f, husbandId, wifeId, childIds });
    }
  }

  const keptPeople = people
    .filter((p) => mainIds.has(p.id))
    .map((p) => ({
      ...p,
      parentFamilyId: p.parentFamilyId && keptFamilyIds.has(p.parentFamilyId) ? p.parentFamilyId : '',
      spouseFamilyIds: (p.spouseFamilyIds || []).filter((fid) => keptFamilyIds.has(fid)),
    }));

  return { people: keptPeople, families: keptFamilies };
}

/**
 * Filters out individuals without a valid recorded first name (e.g. blank or "?"),
 * normalizes all remaining names to Title Case (keeping valid first-name-only entries),
 * removes dangling family references, and keeps only people connected to the main family.
 */
export function cleanAndFormatArchiveRecords(
  people: Person[],
  families: Family[],
  preferredPersonId?: string
): { people: Person[]; families: Family[] } {
  const validPeople: Person[] = [];
  const validIds = new Set<string>();

  for (const p of people) {
    let rawGiven = (p.givenName || '').trim();
    let rawSurname = (p.surname || '').trim();

    if (!rawGiven && p.fullName) {
      const trimmedFull = p.fullName.trim();
      if (rawSurname && trimmedFull.toLowerCase().endsWith(rawSurname.toLowerCase())) {
        rawGiven = trimmedFull.slice(0, trimmedFull.length - rawSurname.length).trim();
      } else {
        const parts = trimmedFull.split(/\s+/);
        rawGiven = parts[0] || '';
        if (!rawSurname && parts.length > 1) {
          rawSurname = parts.slice(1).join(' ');
        }
      }
    }

    if (!hasValidFirstName(rawGiven)) {
      continue;
    }

    const { givenName, surname, fullName } = normalizePersonName(rawGiven, rawSurname);
    const cleanedEvents = (p.events || []).filter((ev) => !isIgnoredMarriageEventType(ev.type));
    validIds.add(p.id);
    validPeople.push({
      ...p,
      givenName,
      surname,
      fullName,
      events: cleanedEvents,
    });
  }

  const validFamilyIds = new Set<string>();
  const cleanedFamilies: Family[] = [];

  for (const f of families) {
    const husbandId = f.husbandId && validIds.has(f.husbandId) ? f.husbandId : '';
    const wifeId = f.wifeId && validIds.has(f.wifeId) ? f.wifeId : '';
    const childIds = (f.childIds || []).filter((cid) => validIds.has(cid));
    if (husbandId || wifeId || childIds.length > 0) {
      validFamilyIds.add(f.id);
      cleanedFamilies.push({ ...f, husbandId, wifeId, childIds });
    }
  }

  const finalPeople = validPeople.map((p) => ({
    ...p,
    parentFamilyId: p.parentFamilyId && validFamilyIds.has(p.parentFamilyId) ? p.parentFamilyId : '',
    spouseFamilyIds: (p.spouseFamilyIds || []).filter((fid) => validFamilyIds.has(fid)),
  }));

  return filterToMainFamily(finalPeople, cleanedFamilies, preferredPersonId);
}
