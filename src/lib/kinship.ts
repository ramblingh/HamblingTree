import type { Family, KinshipResult, KinshipStep, Person } from '../types';

interface AdjEdge {
  to: string;
  rel: 'parent' | 'child' | 'spouse';
  label: string;
}

function ordinal(n: number): string {
  const suffixes = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (suffixes[(v - 20) % 10] || suffixes[v] || suffixes[0]);
}

function getParentIds(person: Person, familyMap: Map<string, Family>): string[] {
  if (!person.parentFamilyId) return [];
  const fam = familyMap.get(person.parentFamilyId);
  if (!fam) return [];
  return [fam.husbandId, fam.wifeId].filter(Boolean);
}

function getAncestorDepths(
  startId: string,
  personMap: Map<string, Person>,
  familyMap: Map<string, Family>
): Map<string, number> {
  const depths = new Map<string, number>();
  const queue: { id: string; depth: number }[] = [{ id: startId, depth: 0 }];
  depths.set(startId, 0);

  while (queue.length > 0) {
    const { id, depth } = queue.shift()!;
    const person = personMap.get(id);
    if (!person) continue;
    for (const pid of getParentIds(person, familyMap)) {
      if (!depths.has(pid) && personMap.has(pid)) {
        depths.set(pid, depth + 1);
        queue.push({ id: pid, depth: depth + 1 });
      }
    }
  }
  return depths;
}

function formatDirectAncestor(d: number, sex: Person['sex']): string {
  if (d === 1) return sex === 'M' ? 'Father' : sex === 'F' ? 'Mother' : 'Parent';
  if (d === 2) return sex === 'M' ? 'Grandfather' : sex === 'F' ? 'Grandmother' : 'Grandparent';
  const greats = d - 2;
  const prefix = greats === 1 ? 'Great-' : `${ordinal(greats)} Great-`;
  const base = sex === 'M' ? 'Grandfather' : sex === 'F' ? 'Grandmother' : 'Grandparent';
  return `${prefix}${base}`;
}

function formatDirectDescendant(d: number, sex: Person['sex']): string {
  if (d === 1) return sex === 'M' ? 'Son' : sex === 'F' ? 'Daughter' : 'Child';
  if (d === 2) return sex === 'M' ? 'Grandson' : sex === 'F' ? 'Granddaughter' : 'Grandchild';
  const greats = d - 2;
  const prefix = greats === 1 ? 'Great-' : `${ordinal(greats)} Great-`;
  const base = sex === 'M' ? 'Grandson' : sex === 'F' ? 'Granddaughter' : 'Grandchild';
  return `${prefix}${base}`;
}

function buildAdjacency(
  people: Person[],
  families: Family[]
): Map<string, AdjEdge[]> {
  const personMap = new Map(people.map((p) => [p.id, p]));
  const adj = new Map<string, AdjEdge[]>();
  const addEdge = (from: string, to: string, rel: AdjEdge['rel'], label: string) => {
    if (!from || !to || from === to || !personMap.has(from) || !personMap.has(to)) return;
    const list = adj.get(from) || [];
    if (!list.some((e) => e.to === to)) {
      list.push({ to, rel, label });
      adj.set(from, list);
    }
  };

  for (const fam of families) {
    const h = fam.husbandId ? personMap.get(fam.husbandId) : undefined;
    const w = fam.wifeId ? personMap.get(fam.wifeId) : undefined;
    if (h && w) {
      addEdge(h.id, w.id, 'spouse', w.sex === 'F' ? 'Wife' : 'Spouse');
      addEdge(w.id, h.id, 'spouse', h.sex === 'M' ? 'Husband' : 'Spouse');
    }
    for (const cid of fam.childIds) {
      const child = personMap.get(cid);
      if (!child) continue;
      if (h) {
        addEdge(h.id, cid, 'child', child.sex === 'M' ? 'Son' : child.sex === 'F' ? 'Daughter' : 'Child');
        addEdge(cid, h.id, 'parent', h.sex === 'M' ? 'Father' : 'Parent');
      }
      if (w) {
        addEdge(w.id, cid, 'child', child.sex === 'M' ? 'Son' : child.sex === 'F' ? 'Daughter' : 'Child');
        addEdge(cid, w.id, 'parent', w.sex === 'F' ? 'Mother' : 'Parent');
      }
    }
  }
  return adj;
}

function findShortestPath(
  startId: string,
  targetId: string,
  adj: Map<string, AdjEdge[]>
): KinshipStep[] {
  if (startId === targetId) return [{ personId: startId, edgeLabel: 'Self' }];
  const queue: string[] = [startId];
  const prev = new Map<string, { from: string; label: string }>();
  const visited = new Set<string>([startId]);

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr === targetId) break;
    for (const edge of adj.get(curr) || []) {
      if (!visited.has(edge.to)) {
        visited.add(edge.to);
        prev.set(edge.to, { from: curr, label: edge.label });
        queue.push(edge.to);
      }
    }
  }

  if (!visited.has(targetId)) return [];
  const steps: KinshipStep[] = [];
  let cursor: string | undefined = targetId;
  while (cursor && cursor !== startId) {
    const link: { from: string; label: string } | undefined = prev.get(cursor);
    if (!link) break;
    steps.unshift({ personId: cursor, edgeLabel: link.label });
    cursor = link.from;
  }
  steps.unshift({ personId: startId, edgeLabel: 'Start' });
  return steps;
}

export function calculateKinship(
  personAId: string,
  personBId: string,
  people: Person[],
  families: Family[]
): KinshipResult | null {
  const personMap = new Map(people.map((p) => [p.id, p]));
  const familyMap = new Map(families.map((f) => [f.id, f]));
  const personA = personMap.get(personAId);
  const personB = personMap.get(personBId);
  if (!personA || !personB) return null;

  if (personAId === personBId) {
    return {
      personAId,
      personBId,
      label: 'Same Individual',
      description: `${personA.fullName} and ${personB.fullName} refer to the same person.`,
      commonAncestorIds: [],
      steps: [{ personId: personAId, edgeLabel: 'Self' }],
    };
  }

  const adj = buildAdjacency(people, families);
  const steps = findShortestPath(personAId, personBId, adj);

  // Check consanguinity (shared ancestors)
  const ancA = getAncestorDepths(personAId, personMap, familyMap);
  const ancB = getAncestorDepths(personBId, personMap, familyMap);

  let bestScore = Infinity;
  let bestDepthA = 0;
  let bestDepthB = 0;
  const commonAncestors: string[] = [];

  for (const [aid, dA] of ancA.entries()) {
    if (ancB.has(aid)) {
      const dB = ancB.get(aid)!;
      const total = dA + dB;
      if (total < bestScore) {
        bestScore = total;
        bestDepthA = dA;
        bestDepthB = dB;
        commonAncestors.length = 0;
        commonAncestors.push(aid);
      } else if (total === bestScore) {
        commonAncestors.push(aid);
      }
    }
  }

  if (commonAncestors.length > 0) {
    let label = 'Blood Relative';
    let description = '';
    const bName = personB.fullName;
    const aName = personA.fullName;
    let degree: number | undefined;
    let removed: number | undefined;

    if (bestDepthA === 0) {
      label = formatDirectDescendant(bestDepthB, personB.sex);
      description = `${bName} is the ${label.toLowerCase()} of ${aName} (${bestDepthB} generation${bestDepthB === 1 ? '' : 's'} below).`;
    } else if (bestDepthB === 0) {
      label = formatDirectAncestor(bestDepthA, personB.sex);
      description = `${bName} is the ${label.toLowerCase()} of ${aName} (${bestDepthA} generation${bestDepthA === 1 ? '' : 's'} above).`;
    } else if (bestDepthA === 1 && bestDepthB === 1) {
      const isFull = commonAncestors.length >= 2;
      const halfPrefix = isFull ? '' : 'Half-';
      label = `${halfPrefix}${personB.sex === 'M' ? 'Brother' : personB.sex === 'F' ? 'Sister' : 'Sibling'}`;
      description = `${bName} is the ${label.toLowerCase()} of ${aName}, sharing ${isFull ? 'both parents' : 'one parent'}.`;
    } else if (bestDepthA === 1 && bestDepthB >= 2) {
      const greats = bestDepthB - 2;
      const prefix = greats === 0 ? '' : greats === 1 ? 'Great-' : `${ordinal(greats)} Great-`;
      label = `${prefix}${personB.sex === 'M' ? 'Nephew' : personB.sex === 'F' ? 'Niece' : 'Nibling'}`;
      description = `${bName} is the ${label.toLowerCase()} of ${aName}.`;
    } else if (bestDepthB === 1 && bestDepthA >= 2) {
      const greats = bestDepthA - 2;
      const prefix = greats === 0 ? '' : greats === 1 ? 'Great-' : `${ordinal(greats)} Great-`;
      label = `${prefix}${personB.sex === 'M' ? 'Uncle' : personB.sex === 'F' ? 'Aunt' : 'Pibling'}`;
      description = `${bName} is the ${label.toLowerCase()} of ${aName}.`;
    } else {
      degree = Math.min(bestDepthA, bestDepthB) - 1;
      removed = Math.abs(bestDepthA - bestDepthB);
      const removedLabel =
        removed === 0
          ? ''
          : removed === 1
          ? ' Once Removed'
          : removed === 2
          ? ' Twice Removed'
          : ` ${removed} Times Removed`;
      label = `${ordinal(degree)} Cousin${removedLabel}`;
      const sharedNames = commonAncestors
        .map((id) => personMap.get(id)?.fullName)
        .filter(Boolean)
        .join(' & ');
      description = `${bName} and ${aName} are ${label.toLowerCase()}, descending from ${sharedNames}.`;
    }

    return {
      personAId,
      personBId,
      label,
      description,
      degree,
      removed,
      commonAncestorIds: commonAncestors,
      steps,
    };
  }

  // Non-blood relationships via shortest graph path
  if (steps.length === 2) {
    const label = personB.sex === 'F' ? 'Wife' : personB.sex === 'M' ? 'Husband' : 'Spouse';
    return {
      personAId,
      personBId,
      label,
      description: `${personB.fullName} is the ${label.toLowerCase()} of ${personA.fullName}.`,
      commonAncestorIds: [],
      steps,
    };
  }

  if (steps.length === 3) {
    const e1 = steps[1].edgeLabel;
    const e2 = steps[2].edgeLabel;
    if ((e1 === 'Wife' || e1 === 'Husband' || e1 === 'Spouse') && (e2 === 'Father' || e2 === 'Mother' || e2 === 'Parent')) {
      const label = `${e2}-in-law`;
      return {
        personAId,
        personBId,
        label,
        description: `${personB.fullName} is the ${label.toLowerCase()} of ${personA.fullName}.`,
        commonAncestorIds: [],
        steps,
      };
    }
    if ((e1 === 'Son' || e1 === 'Daughter' || e1 === 'Child') && (e2 === 'Wife' || e2 === 'Husband' || e2 === 'Spouse')) {
      const label = `${personB.sex === 'M' ? 'Son' : personB.sex === 'F' ? 'Daughter' : 'Child'}-in-law`;
      return {
        personAId,
        personBId,
        label,
        description: `${personB.fullName} is the ${label.toLowerCase()} of ${personA.fullName}.`,
        commonAncestorIds: [],
        steps,
      };
    }
  }

  if (steps.length > 0) {
    return {
      personAId,
      personBId,
      label: `Connected by Marriage (${steps.length - 1} steps)`,
      description: `${personB.fullName} is connected to ${personA.fullName} through ${steps.length - 1} family link${steps.length - 1 === 1 ? '' : 's'}.`,
      commonAncestorIds: [],
      steps,
    };
  }

  return {
    personAId,
    personBId,
    label: 'No Direct Path Found',
    description: `${personA.fullName} and ${personB.fullName} sit on disconnected branches in the current archive.`,
    commonAncestorIds: [],
    steps: [],
  };
}
