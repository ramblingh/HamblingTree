import type { Family, Person } from '../../types';

export type LivingStatus = 'living' | 'deceased' | 'unknown';

/**
 * Determines whether an individual should be treated as living.
 * Anyone with a recorded death date/year OR whose age would exceed 105 years
 * is automatically marked not living ('deceased').
 */
export function getLivingStatus(person: Person): LivingStatus {
  if (typeof person.deathYear === 'number' && Number.isFinite(person.deathYear)) {
    return 'deceased';
  }
  if (person.deathDate && person.deathDate.trim().length > 0) {
    return 'deceased';
  }
  if (typeof person.birthYear === 'number' && Number.isFinite(person.birthYear)) {
    const ageIfAlive = new Date().getFullYear() - person.birthYear;
    return ageIfAlive > 105 ? 'deceased' : 'living';
  }
  return 'unknown';
}

export function getGenderLabel(sex: Person['sex']): string {
  switch (sex) {
    case 'M':
      return 'Male';
    case 'F':
      return 'Female';
    case 'X':
      return 'Other';
    default:
      return 'Unknown';
  }
}

export function getLifeSpanText(person: Person): string {
  const b = person.birthYear ? String(person.birthYear) : person.birthDate ? person.birthDate.slice(0, 12) : '?';
  const status = getLivingStatus(person);
  const d = person.deathYear
    ? String(person.deathYear)
    : person.deathDate?.trim()
    ? person.deathDate.slice(0, 12)
    : status === 'living'
    ? 'Living'
    : status === 'deceased'
    ? 'Not living'
    : '';
  return d ? `${b} – ${d}` : b;
}

export function getParents(person: Person, peopleMap: Map<string, Person>, familyMap: Map<string, Family>): Person[] {
  if (!person.parentFamilyId) return [];
  const fam = familyMap.get(person.parentFamilyId);
  if (!fam) return [];
  return [fam.husbandId, fam.wifeId]
    .map((id) => (id ? peopleMap.get(id) : undefined))
    .filter((p): p is Person => Boolean(p));
}

export function getSpouses(person: Person, peopleMap: Map<string, Person>, familyMap: Map<string, Family>): { spouse: Person; family: Family }[] {
  const out: { spouse: Person; family: Family }[] = [];
  for (const fid of person.spouseFamilyIds || []) {
    const fam = familyMap.get(fid);
    if (!fam) continue;
    const otherId = fam.husbandId === person.id ? fam.wifeId : fam.husbandId;
    if (otherId && peopleMap.has(otherId)) {
      out.push({ spouse: peopleMap.get(otherId)!, family: fam });
    }
  }
  return out;
}

export function getChildren(person: Person, peopleMap: Map<string, Person>, familyMap: Map<string, Family>): Person[] {
  const seen = new Set<string>();
  const out: Person[] = [];
  for (const fid of person.spouseFamilyIds || []) {
    const fam = familyMap.get(fid);
    if (!fam) continue;
    for (const cid of fam.childIds || []) {
      if (!seen.has(cid) && peopleMap.has(cid)) {
        seen.add(cid);
        out.push(peopleMap.get(cid)!);
      }
    }
  }
  return out.sort((a, b) => (a.birthYear || 9999) - (b.birthYear || 9999));
}

/**
 * Assigns each individual a strict generation row index where 0 = oldest ancestor generation
 * and higher numbers = younger generations.
 *
 * Uses bidirectional BFS across parent↔child (+1/-1), spouse↔spouse (0), and sibling↔sibling (0)
 * links so individuals WITHOUT birth or death dates are always placed accurately on the row
 * inferred from their parents, spouses, and children — never pushed to the bottom.
 */
export function computeGenerationLevels(people: Person[], families: Family[]): Map<string, number> {
  const level = new Map<string, number>();
  if (people.length === 0) return level;

  const peopleIds = new Set(people.map((p) => p.id));

  // Build signed-offset adjacency graph: targetGen = sourceGen + delta
  interface Edge {
    to: string;
    delta: number;
  }
  const adj = new Map<string, Edge[]>();
  for (const p of people) adj.set(p.id, []);

  const addEdge = (a?: string, b?: string, delta = 0) => {
    if (!a || !b || a === b || !peopleIds.has(a) || !peopleIds.has(b)) return;
    adj.get(a)!.push({ to: b, delta });
    adj.get(b)!.push({ to: a, delta: -delta });
  };

  for (const fam of families) {
    const h = fam.husbandId && peopleIds.has(fam.husbandId) ? fam.husbandId : '';
    const w = fam.wifeId && peopleIds.has(fam.wifeId) ? fam.wifeId : '';
    const kids = (fam.childIds || []).filter((cid) => peopleIds.has(cid));

    if (h && w) addEdge(h, w, 0);

    for (const cid of kids) {
      if (h) addEdge(h, cid, 1);
      if (w) addEdge(w, cid, 1);
    }

    // Siblings belong on the same generation row even if parents are missing
    for (let i = 1; i < kids.length; i++) {
      addEdge(kids[0], kids[i], 0);
    }
  }

  // Group into connected components and run bidirectional BFS per component
  const visited = new Set<string>();
  const components: { ids: string[]; rawLevels: Map<string, number> }[] = [];

  // Process highest-degree nodes first within each component for stable anchors
  const orderedPeople = [...people].sort(
    (a, b) => (adj.get(b.id)?.length || 0) - (adj.get(a.id)?.length || 0)
  );

  for (const p of orderedPeople) {
    if (visited.has(p.id)) continue;
    const rawLevels = new Map<string, number>();
    const ids: string[] = [];
    const queue: string[] = [p.id];
    visited.add(p.id);
    rawLevels.set(p.id, 0);

    while (queue.length > 0) {
      const curr = queue.shift()!;
      ids.push(curr);
      const currLvl = rawLevels.get(curr)!;
      for (const edge of adj.get(curr) || []) {
        if (!visited.has(edge.to)) {
          visited.add(edge.to);
          rawLevels.set(edge.to, currLvl + edge.delta);
          queue.push(edge.to);
        }
      }
    }

    // Enforce parent -> child ordering within component in case of pedigree collapse / cross-gen marriages
    // while keeping spouses matched whenever possible
    for (let iter = 0; iter < 10; iter++) {
      let changed = false;
      for (const fam of families) {
        const h = fam.husbandId && rawLevels.has(fam.husbandId) ? fam.husbandId : '';
        const w = fam.wifeId && rawLevels.has(fam.wifeId) ? fam.wifeId : '';
        const kids = (fam.childIds || []).filter((cid) => rawLevels.has(cid));

        if (h && w && kids.length > 0) {
          const minKid = Math.min(...kids.map((cid) => rawLevels.get(cid)!));
          // Keep both parents on the exact same row directly above their children if neither is forced lower
          const hParents = peopleIds.has(h) && adj.get(h)!.some((e) => e.delta === -1);
          const wParents = peopleIds.has(w) && adj.get(w)!.some((e) => e.delta === -1);
          if (!hParents && !wParents) {
            const target = minKid - 1;
            if (rawLevels.get(h) !== target) {
              rawLevels.set(h, target);
              changed = true;
            }
            if (rawLevels.get(w) !== target) {
              rawLevels.set(w, target);
              changed = true;
            }
          }
        }

        // Strict invariant: every child must be at least 1 row below their parent(s)
        const maxParent = Math.max(
          h ? rawLevels.get(h)! : -Infinity,
          w ? rawLevels.get(w)! : -Infinity
        );
        if (Number.isFinite(maxParent)) {
          for (const cid of kids) {
            const needed = maxParent + 1;
            if (rawLevels.get(cid)! < needed) {
              rawLevels.set(cid, needed);
              changed = true;
            }
          }
        }
      }
      if (!changed) break;
    }

    // Pull any remaining parentless person directly up to their earliest child - 1 so no ancestor floats rows away
    for (const id of ids) {
      const edges = adj.get(id) || [];
      const hasParent = edges.some((e) => e.delta === -1);
      if (hasParent) continue;
      const childLvls = edges.filter((e) => e.delta === 1).map((e) => rawLevels.get(e.to)!);
      if (childLvls.length > 0) {
        const target = Math.min(...childLvls) - 1;
        const hasSpouseWithParent = edges.some(
          (e) => e.delta === 0 && (adj.get(e.to) || []).some((se) => se.delta === -1)
        );
        if (!hasSpouseWithParent && rawLevels.get(id)! < target) {
          rawLevels.set(id, target);
        }
      }
    }

    // Final spouse alignment when safe (neither spouse is a direct child below the other)
    for (const fam of families) {
      const h = fam.husbandId && rawLevels.has(fam.husbandId) ? fam.husbandId : '';
      const w = fam.wifeId && rawLevels.has(fam.wifeId) ? fam.wifeId : '';
      if (!h || !w) continue;
      const hLvl = rawLevels.get(h)!;
      const wLvl = rawLevels.get(w)!;
      if (hLvl === wLvl) continue;
      const hHasParent = (adj.get(h) || []).some((e) => e.delta === -1);
      const wHasParent = (adj.get(w) || []).some((e) => e.delta === -1);
      const kids = (fam.childIds || []).filter((cid) => rawLevels.has(cid));
      const minKid = kids.length > 0 ? Math.min(...kids.map((cid) => rawLevels.get(cid)!)) : Infinity;

      if (!hHasParent && wHasParent && wLvl < minKid) {
        rawLevels.set(h, wLvl);
      } else if (!wHasParent && hHasParent && hLvl < minKid) {
        rawLevels.set(w, hLvl);
      } else {
        const target = Math.max(hLvl, wLvl);
        if (target < minKid) {
          rawLevels.set(h, target);
          rawLevels.set(w, target);
        }
      }
    }

    // Normalize this component so its top generation is 0
    let minLvl = Infinity;
    rawLevels.forEach((v) => {
      if (v < minLvl) minLvl = v;
    });
    rawLevels.forEach((v, k) => {
      rawLevels.set(k, v - minLvl);
    });

    components.push({ ids, rawLevels });
  }

  // Write normalized levels into output map
  for (const comp of components) {
    comp.rawLevels.forEach((lvl, id) => {
      level.set(id, lvl);
    });
  }

  return level;
}
