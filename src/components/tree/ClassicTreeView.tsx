import React, { useEffect, useMemo } from 'react';
import type { Family, Person } from '../../types';
import { getSurnameHex, normalizeSurnameKey } from '../../lib/surnameColors';
import {
  computeGenerationLevels,
  getChildren,
  getLifeSpanText,
  getParents,
  getSpouses,
} from './treeHelpers';

export interface FocusCoords {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WorldViewport {
  left: number;
  top: number;
  right: number;
  bottom: number;
  scale: number;
}

interface ClassicTreeViewProps {
  people: Person[];
  families: Family[];
  focusPersonId: string;
  viewMode: 'all' | 'focus';
  ancestorDepth: number;
  descendantDepth: number;
  highlightedSurname: string | null;
  surnameColorMap: Map<string, number>;
  isDark: boolean;
  svgRef?: React.RefObject<SVGSVGElement | null>;
  viewBoxStr: string;
  canvasWidth: number;
  canvasHeight: number;
  cullViewport?: WorldViewport | null;
  onSelectPerson: (personId: string) => void;
  onLayoutFocus?: (coords: FocusCoords) => void;
}

const NODE_W = 196;
const NODE_H = 76;
const SPOUSE_GAP = 20; // crisp space for bold marriage line between partners
const SINGLE_SIB_GAP = 14; // tight cluster for unmarried childless siblings
const SIBLING_FAMILY_GAP = 28; // balanced gap between married siblings who each form their own family
const BRANCH_GAP = 44; // clear separator between distinct family branches without blowing up width
const COMP_GAP = 80;
const V_GAP = 72;
const ALL_ROW_GAP = 92;
const PAD_X = 80;
const PAD_Y = 72;

/**
 * Wraps a full name cleanly on word boundaries so the complete name is visible inside a tree card.
 */
function wrapNameLines(fullName: string, maxCharsPerLine = 22, maxLines = 3): string[] {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['Unnamed'];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      if (word.length > maxCharsPerLine) {
        let rest = word;
        while (rest.length > maxCharsPerLine && lines.length < maxLines - 1) {
          lines.push(`${rest.slice(0, maxCharsPerLine - 1)}-`);
          rest = rest.slice(maxCharsPerLine - 1);
        }
        current = rest;
      } else {
        current = word;
      }
      continue;
    }

    if (current.length + 1 + word.length <= maxCharsPerLine) {
      current = `${current} ${word}`;
    } else if (lines.length < maxLines - 1) {
      lines.push(current);
      if (word.length > maxCharsPerLine) {
        let rest = word;
        while (rest.length > maxCharsPerLine && lines.length < maxLines - 1) {
          lines.push(`${rest.slice(0, maxCharsPerLine - 1)}-`);
          rest = rest.slice(maxCharsPerLine - 1);
        }
        current = rest;
      } else {
        current = word;
      }
    } else {
      current = `${current} ${word}`;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

const MARRIAGE_STROKE_W = 3.2;
const LINE_STROKE_W = 1.4;

interface PlacedCard {
  key: string;
  person: Person;
  surnameKey: string;
  x: number;
  y: number;
  isFocus?: boolean;
  isSpouseOfFocus?: boolean;
  isSibling?: boolean;
  hasHiddenParents?: boolean;
  hasHiddenChildren?: boolean;
}

interface OrthoLine {
  id: string;
  d: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  stroke: string;
  strokeWidth: number;
  isMarriage?: boolean;
  dashed?: boolean;
  surnames: string[];
}

interface LabelMark {
  id: string;
  x: number;
  y: number;
  text: string;
  surnames: string[];
}

interface GenBand {
  gen: number;
  y: number;
  height: number;
  label: string;
}

interface AncTree {
  person: Person;
  father?: AncTree;
  mother?: AncTree;
  marriageYear?: number;
  width: number;
  relCenterX: number;
  depth: number;
}

interface DescTree {
  person: Person;
  spouse?: Person;
  marriageYear?: number;
  children: DescTree[];
  unitWidth: number;
  isFamily: boolean;
  width: number;
  depth: number;
}

interface GenUnit {
  id: string;
  gen: number; // local generation inside component
  members: Person[];
  parentFamilyId: string;
  width: number;
  isFamily: boolean; // true if couple (2+ members) or has children
  x: number; // left edge X within component
  subtreeWidth: number;
  parentUnitId: string | null;
  childUnitIds: string[];
}

function uniqueSurnames(list: (Person | undefined)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of list) {
    if (!p?.surname) continue;
    const k = normalizeSurnameKey(p.surname);
    if (k && !seen.has(k)) {
      seen.add(k);
      out.push(k);
    }
  }
  return out;
}

function pathBounds(d: string): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const re = /[ML]\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(d)) !== null) {
    const x = parseFloat(m[1]);
    const y = parseFloat(m[2]);
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return { minX, minY, maxX, maxY };
}

function makeLine(
  id: string,
  d: string,
  stroke: string,
  strokeWidth: number,
  surnames: string[],
  opts?: { isMarriage?: boolean; dashed?: boolean }
): OrthoLine {
  const b = pathBounds(d);
  return {
    id,
    d,
    ...b,
    stroke,
    strokeWidth,
    surnames,
    isMarriage: opts?.isMarriage,
    dashed: opts?.dashed,
  };
}

/**
 * Full-archive family-tree layout matching classic genealogy charts:
 * - Every generation strictly locked onto its own horizontal row (missing dates inferred from links).
 * - Each married sibling / nuclear family owns a recursive subtree span so individual families
 *   sit in separated clusters with generous gaps instead of one packed block of names.
 * - Bold marriage lines link couples clearly across the chart.
 */
function buildAllMembersLayout(
  people: Person[],
  families: Family[],
  focusPersonId: string,
  isDark: boolean
): {
  width: number;
  height: number;
  cards: PlacedCard[];
  lines: OrthoLine[];
  labels: LabelMark[];
  genBands: GenBand[];
  focusCenter?: { x: number; y: number };
} {
  if (people.length === 0) {
    return { width: 800, height: 400, cards: [], lines: [], labels: [], genBands: [] };
  }

  const lineColor = isDark ? '#786E63' : '#6B6258';
  const marriageColor = isDark ? '#F0C990' : '#2C1B0E';

  const peopleMap = new Map(people.map((p) => [p.id, p]));
  const familyMap = new Map(families.map((f) => [f.id, f]));

  // Find connected components
  const adj = new Map<string, Set<string>>();
  for (const p of people) adj.set(p.id, new Set());
  const connect = (a?: string, b?: string) => {
    if (!a || !b || a === b || !adj.has(a) || !adj.has(b)) return;
    adj.get(a)!.add(b);
    adj.get(b)!.add(a);
  };
  for (const f of families) {
    connect(f.husbandId, f.wifeId);
    for (const cid of f.childIds) {
      connect(f.husbandId, cid);
      connect(f.wifeId, cid);
    }
    for (let i = 1; i < f.childIds.length; i++) {
      connect(f.childIds[0], f.childIds[i]);
    }
  }

  const visited = new Set<string>();
  const components: Person[][] = [];
  for (const p of people) {
    if (visited.has(p.id)) continue;
    const comp: Person[] = [];
    const queue = [p.id];
    visited.add(p.id);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      comp.push(peopleMap.get(curr)!);
      for (const next of adj.get(curr) || []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    components.push(comp);
  }

  // Sort components so the focus person's tree comes first, then largest first
  components.sort((a, b) => {
    const aHasFocus = a.some((p) => p.id === focusPersonId) ? 1 : 0;
    const bHasFocus = b.some((p) => p.id === focusPersonId) ? 1 : 0;
    if (aHasFocus !== bHasFocus) return bHasFocus - aHasFocus;
    return b.length - a.length;
  });

  // Compute strict generation rows per component
  const compData = components.map((compPeople) => {
    const compIds = new Set(compPeople.map((p) => p.id));
    const compFamilies = families.filter(
      (f) =>
        (f.husbandId && compIds.has(f.husbandId)) ||
        (f.wifeId && compIds.has(f.wifeId)) ||
        f.childIds.some((cid) => compIds.has(cid))
    );
    const levels = computeGenerationLevels(compPeople, compFamilies);
    let maxGen = 0;
    levels.forEach((lvl) => {
      if (lvl > maxGen) maxGen = lvl;
    });

    const dated = compPeople.filter((p) => typeof p.birthYear === 'number' && Number.isFinite(p.birthYear));
    let anchorBirthZero: number | null = null;
    if (dated.length > 0) {
      const est = dated
        .map((p) => (p.birthYear as number) - (levels.get(p.id) || 0) * 28)
        .sort((a, b) => a - b);
      anchorBirthZero = est[Math.floor(est.length / 2)];
    }

    return { compPeople, compFamilies, levels, maxGen, anchorBirthZero, rowOffset: 0 };
  });

  // Align disconnected branches vertically with the main tree by median birth year
  const mainComp = compData[0];
  let minGlobalGen = 0;
  let maxGlobalGen = mainComp.maxGen;
  if (mainComp.anchorBirthZero !== null) {
    for (let i = 1; i < compData.length; i++) {
      const cd = compData[i];
      if (cd.anchorBirthZero !== null) {
        const shift = Math.round((cd.anchorBirthZero - mainComp.anchorBirthZero) / 28);
        cd.rowOffset = Math.max(-mainComp.maxGen, Math.min(mainComp.maxGen, shift));
      }
      if (cd.rowOffset < minGlobalGen) minGlobalGen = cd.rowOffset;
      if (cd.rowOffset + cd.maxGen > maxGlobalGen) maxGlobalGen = cd.rowOffset + cd.maxGen;
    }
  }
  const normalizeShift = -minGlobalGen;
  const totalGens = maxGlobalGen + normalizeShift + 1;

  const allCards: PlacedCard[] = [];
  const allLines: OrthoLine[] = [];
  const allLabels: LabelMark[] = [];

  let compOffsetX = PAD_X;

  for (const cd of compData) {
    const { compPeople, compFamilies, levels, maxGen } = cd;
    const globalShift = cd.rowOffset + normalizeShift;

    // 1) Group spouses into side-by-side GenUnits inside each generation row
    const rowPeople: Person[][] = Array.from({ length: maxGen + 1 }, () => []);
    for (const p of compPeople) {
      const lvl = levels.get(p.id) || 0;
      rowPeople[lvl].push(p);
    }

    const unitsById = new Map<string, GenUnit>();
    const personToUnit = new Map<string, GenUnit>();
    const rows: GenUnit[][] = [];

    for (let g = 0; g <= maxGen; g++) {
      const inRow = rowPeople[g].sort(
        (a, b) =>
          (a.birthYear || 9999) - (b.birthYear || 9999) ||
          a.surname.localeCompare(b.surname) ||
          a.fullName.localeCompare(b.fullName)
      );
      const inRowIds = new Set(inRow.map((p) => p.id));
      const claimed = new Set<string>();
      const rowUnits: GenUnit[] = [];

      for (const p of inRow) {
        if (claimed.has(p.id)) continue;
        const members: Person[] = [p];
        claimed.add(p.id);

        // Attach all spouses on this same row directly beside this person
        const queue = [p];
        while (queue.length > 0) {
          const curr = queue.shift()!;
          for (const fid of curr.spouseFamilyIds || []) {
            const fam = familyMap.get(fid);
            if (!fam) continue;
            const otherId = fam.husbandId === curr.id ? fam.wifeId : fam.husbandId;
            if (otherId && inRowIds.has(otherId) && !claimed.has(otherId)) {
              const spouse = peopleMap.get(otherId)!;
              if (members.length === 1 && curr.sex === 'F' && spouse.sex === 'M') {
                members.unshift(spouse);
              } else {
                members.push(spouse);
              }
              claimed.add(otherId);
              queue.push(spouse);
            }
          }
        }

        const primaryParentFam = members.find((m) => m.parentFamilyId)?.parentFamilyId || '';
        const unit: GenUnit = {
          id: `u_${g}_${p.id}`,
          gen: g,
          members,
          parentFamilyId: primaryParentFam,
          width: members.length * NODE_W + (members.length - 1) * SPOUSE_GAP,
          isFamily: members.length > 1,
          x: 0,
          subtreeWidth: 0,
          parentUnitId: null,
          childUnitIds: [],
        };
        unitsById.set(unit.id, unit);
        for (const m of members) personToUnit.set(m.id, unit);
        rowUnits.push(unit);
      }
      rows.push(rowUnits);
    }

    // 2) Assign a single spanning-tree parent unit to each unit so every family expands into its own subtree
    // Gather candidate parent units for each unit (could have 0, 1, or 2 if both spouses have parents in chart)
    const getParentCandidates = (u: GenUnit): GenUnit[] => {
      const seen = new Set<string>();
      const out: GenUnit[] = [];
      for (const m of u.members) {
        if (!m.parentFamilyId) continue;
        const fam = familyMap.get(m.parentFamilyId);
        if (!fam) continue;
        const hu = fam.husbandId ? personToUnit.get(fam.husbandId) : undefined;
        const wu = fam.wifeId ? personToUnit.get(fam.wifeId) : undefined;
        for (const cand of [hu, wu]) {
          if (cand && cand.id !== u.id && cand.gen < u.gen && !seen.has(cand.id)) {
            seen.add(cand.id);
            out.push(cand);
          }
        }
      }
      return out;
    };

    // Prefer keeping units attached to the parent unit with the most descendants / oldest birth year
    const unitChildrenPotential = new Map<string, number>();
    for (const u of unitsById.values()) {
      let count = 0;
      for (const m of u.members) {
        for (const fid of m.spouseFamilyIds || []) {
          const fam = familyMap.get(fid);
          if (fam) count += fam.childIds.length;
        }
      }
      if (count > 0) u.isFamily = true;
      unitChildrenPotential.set(u.id, count);
    }

    for (let g = 1; g <= maxGen; g++) {
      for (const u of rows[g]) {
        const candidates = getParentCandidates(u);
        if (candidates.length === 0) continue;
        // Prefer focus surname / largest parent family so primary family lines stay cohesive
        candidates.sort((a, b) => {
          const aFocus = a.members.some((m) => m.id === focusPersonId) ? 1 : 0;
          const bFocus = b.members.some((m) => m.id === focusPersonId) ? 1 : 0;
          if (aFocus !== bFocus) return bFocus - aFocus;
          const aSize = unitChildrenPotential.get(a.id) || 0;
          const bSize = unitChildrenPotential.get(b.id) || 0;
          if (aSize !== bSize) return bSize - aSize;
          return a.id.localeCompare(b.id);
        });
        const chosen = candidates[0];
        u.parentUnitId = chosen.id;
        chosen.childUnitIds.push(u.id);
        // Set unit's display parentFamilyId to match the chosen owning parent unit for sibling grouping
        const linkingMember = u.members.find((m) => {
          if (!m.parentFamilyId) return false;
          const fam = familyMap.get(m.parentFamilyId);
          return fam && chosen.members.some((cm) => cm.id === fam.husbandId || cm.id === fam.wifeId);
        });
        if (linkingMember?.parentFamilyId) {
          u.parentFamilyId = linkingMember.parentFamilyId;
        }
      }
    }

    // Order each parent's children: sort by birth year (keeping married families neatly spaced)
    for (const u of unitsById.values()) {
      u.childUnitIds.sort((aid, bid) => {
        const a = unitsById.get(aid)!;
        const b = unitsById.get(bid)!;
        const aYear = Math.min(...a.members.map((m) => m.birthYear || 9999));
        const bYear = Math.min(...b.members.map((m) => m.birthYear || 9999));
        return aYear - bYear || a.id.localeCompare(b.id);
      });
    }

    // Helper: gap between two adjacent sibling units — big gap if either is a married/parent family!
    const siblingGap = (left: GenUnit, right: GenUnit): number => {
      if (left.isFamily || right.isFamily) return SIBLING_FAMILY_GAP;
      return SINGLE_SIB_GAP;
    };

    // 3) Recursive bottom-up subtree width computation (ensures every individual family gets its own space!)
    const computeSubtreeWidth = (u: GenUnit): number => {
      if (u.childUnitIds.length === 0) {
        u.subtreeWidth = u.width;
        return u.subtreeWidth;
      }
      let sum = 0;
      u.childUnitIds.forEach((cid, idx) => {
        const child = unitsById.get(cid)!;
        if (idx > 0) {
          const prev = unitsById.get(u.childUnitIds[idx - 1])!;
          sum += siblingGap(prev, child);
        }
        sum += computeSubtreeWidth(child);
      });
      u.subtreeWidth = Math.max(u.width, sum);
      return u.subtreeWidth;
    };

    const roots = [...unitsById.values()].filter((u) => !u.parentUnitId);
    // Sort root trees so the focus person's ancestor tree sits centrally/first, grouped by generation
    const subtreeContainsFocus = new Map<string, boolean>();
    const checkFocus = (u: GenUnit): boolean => {
      if (u.members.some((m) => m.id === focusPersonId)) {
        subtreeContainsFocus.set(u.id, true);
        return true;
      }
      let found = false;
      for (const cid of u.childUnitIds) {
        if (checkFocus(unitsById.get(cid)!)) found = true;
      }
      subtreeContainsFocus.set(u.id, found);
      return found;
    };
    for (const r of roots) {
      checkFocus(r);
      computeSubtreeWidth(r);
    }

    // Order root trees: place in-law/other-parent roots adjacent to their married descendants!
    const getDescendantAttachmentOrder = (r: GenUnit): number => {
      // Find earliest linked child family (if this root is a spouse's parents tree)
      let score = 0;
      for (const m of r.members) {
        for (const fid of m.spouseFamilyIds || []) {
          const fam = familyMap.get(fid);
          if (!fam) continue;
          for (const cid of fam.childIds) {
            const cu = personToUnit.get(cid);
            if (cu && cu.parentUnitId && cu.parentUnitId !== r.id) {
              score += 1;
            }
          }
        }
      }
      return score;
    };

    roots.sort((a, b) => {
      const af = subtreeContainsFocus.get(a.id) ? 1 : 0;
      const bf = subtreeContainsFocus.get(b.id) ? 1 : 0;
      if (af !== bf) return bf - af;
      const ad = getDescendantAttachmentOrder(a);
      const bd = getDescendantAttachmentOrder(b);
      if (ad !== bd) return ad - bd;
      return b.subtreeWidth - a.subtreeWidth;
    });

    // 4) Recursive top-down placement — centers each parent couple directly above its children's family subtrees
    const placeSubtree = (u: GenUnit, leftX: number) => {
      if (u.childUnitIds.length === 0) {
        u.x = leftX + (u.subtreeWidth - u.width) / 2;
        return;
      }
      let cursor = leftX;
      const childrenTotalW = u.childUnitIds.reduce((acc, cid, idx) => {
        const child = unitsById.get(cid)!;
        const g = idx > 0 ? siblingGap(unitsById.get(u.childUnitIds[idx - 1])!, child) : 0;
        return acc + g + child.subtreeWidth;
      }, 0);
      cursor += (u.subtreeWidth - childrenTotalW) / 2;

      const childCenters: number[] = [];
      u.childUnitIds.forEach((cid, idx) => {
        const child = unitsById.get(cid)!;
        if (idx > 0) {
          cursor += siblingGap(unitsById.get(u.childUnitIds[idx - 1])!, child);
        }
        placeSubtree(child, cursor);
        childCenters.push(child.x + child.width / 2);
        cursor += child.subtreeWidth;
      });

      const firstC = childCenters[0];
      const lastC = childCenters[childCenters.length - 1];
      u.x = (firstC + lastC) / 2 - u.width / 2;
    };

    let rootCursor = 0;
    for (const r of roots) {
      placeSubtree(r, rootCursor);
      rootCursor += r.subtreeWidth + BRANCH_GAP;
    }

    // Pull orphan parent-units (e.g., wife's parents who were separate roots) close to the horizontal position of their married child
    for (const r of roots) {
      if (r.id && subtreeContainsFocus.get(r.id)) continue;
      if (r.childUnitIds.length > 0) continue;
      const linkedChildXs: number[] = [];
      for (const m of r.members) {
        for (const fid of m.spouseFamilyIds || []) {
          const fam = familyMap.get(fid);
          if (!fam) continue;
          for (const cid of fam.childIds) {
            const cu = personToUnit.get(cid);
            if (cu) linkedChildXs.push(cu.x + cu.width / 2);
          }
        }
      }
      if (linkedChildXs.length > 0) {
        const avgX = linkedChildXs.reduce((s, v) => s + v, 0) / linkedChildXs.length;
        r.x = avgX - r.width / 2;
      }
    }

    // 5) Per-row collision-free spacing pass preserving distinct gaps between separate families
    const enforceRowGaps = (units: GenUnit[]) => {
      units.sort((a, b) => a.x - b.x || a.parentFamilyId.localeCompare(b.parentFamilyId));
      for (let i = 1; i < units.length; i++) {
        const prev = units[i - 1];
        const curr = units[i];
        const sameParent =
          prev.parentUnitId !== null && prev.parentUnitId === curr.parentUnitId;
        const requiredGap = sameParent
          ? siblingGap(prev, curr)
          : BRANCH_GAP;
        const minX = prev.x + prev.width + requiredGap;
        if (curr.x < minX) {
          curr.x = minX;
        }
      }
    };

    for (let g = 0; g <= maxGen; g++) {
      enforceRowGaps(rows[g]);
    }

    // Center parent units cleanly over their children one final time where room allows
    for (let g = maxGen - 1; g >= 0; g--) {
      const units = rows[g];
      for (let i = 0; i < units.length; i++) {
        const u = units[i];
        if (u.childUnitIds.length === 0) continue;
        const childCenters = u.childUnitIds.map((cid) => {
          const c = unitsById.get(cid)!;
          return c.x + c.width / 2;
        });
        const idealX = (Math.min(...childCenters) + Math.max(...childCenters)) / 2 - u.width / 2;
        const minAllowed =
          i > 0
            ? units[i - 1].x +
              units[i - 1].width +
              (units[i - 1].parentUnitId === u.parentUnitId && u.parentUnitId !== null
                ? siblingGap(units[i - 1], u)
                : BRANCH_GAP)
            : -Infinity;
        const maxAllowed =
          i < units.length - 1
            ? units[i + 1].x -
              u.width -
              (units[i + 1].parentUnitId === u.parentUnitId && u.parentUnitId !== null
                ? siblingGap(u, units[i + 1])
                : BRANCH_GAP)
            : Infinity;
        if (minAllowed <= maxAllowed) {
          u.x = Math.max(minAllowed, Math.min(maxAllowed, idealX));
        }
      }
    }

    // Normalize component X so leftmost card starts at compOffsetX
    let minCompX = Infinity;
    let maxCompX = -Infinity;
    for (const u of unitsById.values()) {
      if (u.x < minCompX) minCompX = u.x;
      if (u.x + u.width > maxCompX) maxCompX = u.x + u.width;
    }
    const compShiftX = compOffsetX - minCompX;
    const compWidth = Math.max(NODE_W, maxCompX - minCompX);

    const personCoords = new Map<string, { x: number; y: number }>();

    for (let g = 0; g <= maxGen; g++) {
      const globalRow = g + globalShift;
      const y = PAD_Y + globalRow * (NODE_H + ALL_ROW_GAP);
      for (const u of rows[g]) {
        u.members.forEach((person, idx) => {
          const x = u.x + compShiftX + idx * (NODE_W + SPOUSE_GAP);
          personCoords.set(person.id, { x, y });
          allCards.push({
            key: `all_${person.id}`,
            person,
            surnameKey: normalizeSurnameKey(person.surname),
            x,
            y,
            isFocus: person.id === focusPersonId,
          });
        });
      }
    }

    // 6) Draw BOLD marriage lines and staggered orthogonal parent→child sibling brackets
    const gapFamilies = new Map<
      number,
      {
        fam: Family;
        unionX: number;
        unionY: number;
        childCoords: { person: Person; x: number; y: number }[];
        hPerson?: Person;
        wPerson?: Person;
      }[]
    >();

    for (const fam of compFamilies) {
      const hPerson = fam.husbandId ? peopleMap.get(fam.husbandId) : undefined;
      const wPerson = fam.wifeId ? peopleMap.get(fam.wifeId) : undefined;
      const hPos = fam.husbandId ? personCoords.get(fam.husbandId) : undefined;
      const wPos = fam.wifeId ? personCoords.get(fam.wifeId) : undefined;
      const marriageSurnames = uniqueSurnames([hPerson, wPerson]);

      let unionX: number | undefined;
      let unionY: number | undefined;

      if (hPos && wPos) {
        const left = hPos.x <= wPos.x ? hPos : wPos;
        const right = hPos.x <= wPos.x ? wPos : hPos;
        const sameRow = Math.abs(left.y - right.y) < 1;

        if (sameRow && Math.abs(right.x - (left.x + NODE_W) - SPOUSE_GAP) < 2) {
          // Directly adjacent spouses: thick, bold horizontal marriage bar!
          const barY = left.y + NODE_H / 2;
          unionX = left.x + NODE_W + SPOUSE_GAP / 2;
          unionY = barY;
          allLines.push(
            makeLine(
              `all_m_${fam.id}`,
              `M ${left.x + NODE_W} ${barY} L ${right.x} ${barY}`,
              marriageColor,
              MARRIAGE_STROKE_W,
              marriageSurnames,
              { isMarriage: true }
            )
          );
          if (fam.marriageYear) {
            allLabels.push({
              id: `all_my_${fam.id}`,
              x: unionX,
              y: barY - 8,
              text: `m. ${fam.marriageYear}`,
              surnames: marriageSurnames,
            });
          }
        } else {
          // Non-adjacent spouses (e.g. remarriage): bold bracket cleanly beneath the row
          const yLow = Math.max(left.y, right.y) + NODE_H + 12;
          const lCX = left.x + NODE_W / 2;
          const rCX = right.x + NODE_W / 2;
          unionX = (lCX + rCX) / 2;
          unionY = yLow;
          allLines.push(
            makeLine(
              `all_m_${fam.id}`,
              `M ${lCX} ${left.y + NODE_H} L ${lCX} ${yLow} L ${rCX} ${yLow} L ${rCX} ${right.y + NODE_H}`,
              marriageColor,
              2.6,
              marriageSurnames,
              { isMarriage: true, dashed: true }
            )
          );
          if (fam.marriageYear) {
            allLabels.push({
              id: `all_my_${fam.id}`,
              x: unionX,
              y: yLow - 5,
              text: `m. ${fam.marriageYear}`,
              surnames: marriageSurnames,
            });
          }
        }
      } else if (hPos || wPos) {
        const single = (hPos || wPos)!;
        unionX = single.x + NODE_W / 2;
        unionY = single.y + NODE_H;
      }

      const childCoords = fam.childIds
        .map((cid) => {
          const pos = personCoords.get(cid);
          const p = peopleMap.get(cid);
          return pos && p ? { person: p, x: pos.x, y: pos.y } : null;
        })
        .filter((item): item is { person: Person; x: number; y: number } => Boolean(item));

      if (unionX !== undefined && unionY !== undefined && childCoords.length > 0) {
        const childTopY = Math.min(...childCoords.map((c) => c.y));
        const laneKey = Math.round(childTopY);
        const list = gapFamilies.get(laneKey) || [];
        list.push({ fam, unionX, unionY, childCoords, hPerson, wPerson });
        gapFamilies.set(laneKey, list);
      }
    }

    // Track horizontal rail lane allocations with interval packing so unrelated horizontal rails never collide
    for (const [childTopY, list] of gapFamilies.entries()) {
      list.sort((a, b) => {
        const aSpan = Math.abs(Math.max(a.unionX, ...a.childCoords.map((c) => c.x + NODE_W / 2)) - Math.min(a.unionX, ...a.childCoords.map((c) => c.x + NODE_W / 2)));
        const bSpan = Math.abs(Math.max(b.unionX, ...b.childCoords.map((c) => c.x + NODE_W / 2)) - Math.min(b.unionX, ...b.childCoords.map((c) => c.x + NODE_W / 2)));
        return aSpan - bSpan || a.unionX - b.unionX;
      });

      const lanes: { minX: number; maxX: number }[][] = [];
      const baseBottomY = childTopY - 22;
      const laneSpacing = 11;
      const maxLanes = 6;

      list.forEach(({ fam, unionX, unionY, childCoords, hPerson, wPerson }) => {
        const childCenters = childCoords.map((c) => c.x + NODE_W / 2);
        const minX = Math.min(unionX, ...childCenters);
        const maxX = Math.max(unionX, ...childCenters);

        // Pick lowest lane that doesn't overlap horizontally with another family's rail
        let chosenLane = -1;
        for (let l = 0; l < lanes.length; l++) {
          const overlaps = lanes[l].some((iv) => !(maxX + 12 < iv.minX || minX - 12 > iv.maxX));
          if (!overlaps) {
            chosenLane = l;
            break;
          }
        }
        if (chosenLane === -1) {
          if (lanes.length < maxLanes) {
            chosenLane = lanes.length;
            lanes.push([]);
          } else {
            chosenLane = lanes.length % maxLanes;
          }
        }
        lanes[chosenLane].push({ minX, maxX });

        const railY = baseBottomY - chosenLane * laneSpacing;
        const parentSurnames = uniqueSurnames([hPerson, wPerson]);
        const familySurnames = uniqueSurnames([hPerson, wPerson, ...childCoords.map((c) => c.person)]);

        // Stem from couple down to sibling rail
        allLines.push(
          makeLine(
            `all_st_${fam.id}`,
            `M ${unionX} ${unionY} L ${unionX} ${railY}`,
            lineColor,
            LINE_STROKE_W,
            familySurnames
          )
        );
        // Horizontal sibling rail
        if (maxX - minX > 0.5) {
          allLines.push(
            makeLine(
              `all_br_${fam.id}`,
              `M ${minX} ${railY} L ${maxX} ${railY}`,
              lineColor,
              LINE_STROKE_W,
              familySurnames
            )
          );
        }
        // Individual vertical drop into each child
        childCoords.forEach((c, cIdx) => {
          const cx = c.x + NODE_W / 2;
          const dropSurnames = uniqueSurnames([hPerson, wPerson, c.person]);
          allLines.push(
            makeLine(
              `all_cd_${fam.id}_${cIdx}`,
              `M ${cx} ${railY} L ${cx} ${c.y}`,
              lineColor,
              LINE_STROKE_W,
              dropSurnames.length > 0 ? dropSurnames : parentSurnames
            )
          );
        });
      });
    }

    compOffsetX += compWidth + COMP_GAP;
  }

  const totalWidth = Math.max(920, compOffsetX - COMP_GAP + PAD_X);
  const totalHeight = Math.max(460, PAD_Y * 2 + (totalGens - 1) * (NODE_H + ALL_ROW_GAP) + NODE_H);

  const genBands: GenBand[] = Array.from({ length: totalGens }, (_, g) => ({
    gen: g + 1,
    y: PAD_Y + g * (NODE_H + ALL_ROW_GAP) - 20,
    height: NODE_H + 40,
    label: `Gen ${g + 1}`,
  }));

  const focusCard = allCards.find((c) => c.isFocus);
  const focusCenter = focusCard
    ? { x: focusCard.x + NODE_W / 2, y: focusCard.y + NODE_H / 2 }
    : undefined;

  return {
    width: totalWidth,
    height: totalHeight,
    cards: allCards,
    lines: allLines,
    labels: allLabels,
    genBands,
    focusCenter,
  };
}

const ClassicTreeViewInner: React.FC<ClassicTreeViewProps> = ({
  people,
  families,
  focusPersonId,
  viewMode,
  ancestorDepth,
  descendantDepth,
  highlightedSurname,
  surnameColorMap,
  isDark,
  svgRef,
  viewBoxStr,
  canvasWidth,
  canvasHeight,
  cullViewport,
  onSelectPerson,
  onLayoutFocus,
}) => {
  const layout = useMemo(() => {
    if (viewMode === 'all') {
      return buildAllMembersLayout(people, families, focusPersonId, isDark);
    }

    const peopleMap = new Map(people.map((p) => [p.id, p]));
    const familyMap = new Map(families.map((f) => [f.id, f]));
    const focus = peopleMap.get(focusPersonId) || people[0];
    if (!focus) {
      return {
        width: 800,
        height: 400,
        cards: [] as PlacedCard[],
        lines: [] as OrthoLine[],
        labels: [] as LabelMark[],
        genBands: [] as GenBand[],
      };
    }

    const lineColor = isDark ? '#786E63' : '#6B6258';
    const marriageColor = isDark ? '#F0C990' : '#2C1B0E';

    const buildAnc = (person: Person, depth: number, visited: Set<string>): AncTree => {
      const nextVisited = new Set(visited);
      nextVisited.add(person.id);

      let father: AncTree | undefined;
      let mother: AncTree | undefined;
      let marriageYear: number | undefined;

      if (depth < ancestorDepth && person.parentFamilyId) {
        const fam = familyMap.get(person.parentFamilyId);
        if (fam) {
          marriageYear = fam.marriageYear;
          const fP = fam.husbandId ? peopleMap.get(fam.husbandId) : undefined;
          const mP = fam.wifeId ? peopleMap.get(fam.wifeId) : undefined;
          if (fP && !nextVisited.has(fP.id)) {
            father = buildAnc(fP, depth + 1, nextVisited);
          }
          if (mP && !nextVisited.has(mP.id)) {
            mother = buildAnc(mP, depth + 1, nextVisited);
          }
        }
      }

      let width = NODE_W;
      let relCenterX = NODE_W / 2;

      if (father && mother) {
        width = father.width + SIBLING_FAMILY_GAP + mother.width;
        relCenterX = (father.relCenterX + (father.width + SIBLING_FAMILY_GAP + mother.relCenterX)) / 2;
      } else if (father) {
        width = Math.max(NODE_W, father.width);
        relCenterX = father.relCenterX;
      } else if (mother) {
        width = Math.max(NODE_W, mother.width);
        relCenterX = mother.relCenterX;
      }

      return { person, father, mother, marriageYear, width, relCenterX, depth };
    };

    const ancRoot = buildAnc(focus, 0, new Set());
    let actualAncDepth = 0;
    const scanAncDepth = (node: AncTree) => {
      actualAncDepth = Math.max(actualAncDepth, node.depth);
      if (node.father) scanAncDepth(node.father);
      if (node.mother) scanAncDepth(node.mother);
    };
    scanAncDepth(ancRoot);

    const buildDesc = (person: Person, depth: number, visited: Set<string>): DescTree => {
      const nextVisited = new Set(visited);
      nextVisited.add(person.id);

      const spousePairs = getSpouses(person, peopleMap, familyMap);
      const primarySpousePair = spousePairs[0];
      const spouse =
        primarySpousePair && !nextVisited.has(primarySpousePair.spouse.id)
          ? primarySpousePair.spouse
          : undefined;
      if (spouse) nextVisited.add(spouse.id);

      const unitWidth = spouse ? NODE_W * 2 + SPOUSE_GAP : NODE_W;
      const children: DescTree[] = [];

      if (depth < descendantDepth) {
        const kids = getChildren(person, peopleMap, familyMap);
        for (const kid of kids) {
          if (!nextVisited.has(kid.id)) {
            children.push(buildDesc(kid, depth + 1, nextVisited));
          }
        }
      }

      const kidsTotalWidth = children.reduce((sum, c, idx) => {
        const prev = idx > 0 ? children[idx - 1] : null;
        const g = prev ? (prev.isFamily || c.isFamily ? SIBLING_FAMILY_GAP : SINGLE_SIB_GAP) : 0;
        return sum + g + c.width;
      }, 0);

      const isFamily = Boolean(spouse) || children.length > 0;
      return {
        person,
        spouse,
        marriageYear: primarySpousePair?.family.marriageYear,
        children,
        unitWidth,
        isFamily,
        width: Math.max(unitWidth, kidsTotalWidth),
        depth,
      };
    };

    const descRoot = buildDesc(focus, 0, new Set());

    // Include focus's siblings WITH their own spouses & descendant families!
    const siblingTrees: DescTree[] = [];
    if (focus.parentFamilyId) {
      const pFam = familyMap.get(focus.parentFamilyId);
      if (pFam) {
        const sibs = pFam.childIds
          .filter((cid) => cid !== focus.id && peopleMap.has(cid))
          .map((cid) => peopleMap.get(cid)!)
          .sort((a, b) => (a.birthYear || 9999) - (b.birthYear || 9999));
        for (const sib of sibs) {
          siblingTrees.push(buildDesc(sib, 0, new Set([focus.id])));
        }
      }
    }

    const leftSibs = siblingTrees.slice(0, Math.ceil(siblingTrees.length / 2));
    const rightSibs = siblingTrees.slice(Math.ceil(siblingTrees.length / 2));

    const sumTreesW = (arr: DescTree[]) =>
      arr.reduce((sum, t, idx) => {
        const gap = idx > 0 ? (arr[idx - 1].isFamily || t.isFamily ? SIBLING_FAMILY_GAP : SINGLE_SIB_GAP) : 0;
        return sum + gap + t.width;
      }, 0);

    const leftWidth = sumTreesW(leftSibs);
    const rightWidth = sumTreesW(rightSibs);

    const centerY = PAD_Y + actualAncDepth * (NODE_H + V_GAP);
    const focusCenterX = PAD_X + Math.max(ancRoot.relCenterX, leftWidth + BRANCH_GAP + descRoot.width / 2);
    const focusX = focusCenterX - NODE_W / 2;

    const cards: PlacedCard[] = [];
    const lines: OrthoLine[] = [];
    const labels: LabelMark[] = [];

    const hasParentsBeyond = (p: Person) => getParents(p, peopleMap, familyMap).length > 0;
    const hasKidsBeyond = (p: Person) => getChildren(p, peopleMap, familyMap).length > 0;

    const placeAnc = (node: AncTree, childX: number, childY: number, isRoot: boolean) => {
      const childCenterX = childX + NODE_W / 2;
      const nodeLeftEdge = childCenterX - node.relCenterX;

      if (!isRoot) {
        cards.push({
          key: `anc_${node.person.id}`,
          person: node.person,
          surnameKey: normalizeSurnameKey(node.person.surname),
          x: childX,
          y: childY,
          hasHiddenParents: node.depth === ancestorDepth && hasParentsBeyond(node.person),
        });
      }

      if (!node.father && !node.mother) return;

      const parentY = childY - (NODE_H + V_GAP);
      const midY = childY - V_GAP / 2;

      if (node.father && node.mother) {
        const fatherX = nodeLeftEdge + node.father.relCenterX - NODE_W / 2;
        const motherX =
          nodeLeftEdge + node.father.width + SIBLING_FAMILY_GAP + node.mother.relCenterX - NODE_W / 2;
        placeAnc(node.father, fatherX, parentY, false);
        placeAnc(node.mother, motherX, parentY, false);

        const fCX = fatherX + NODE_W / 2;
        const mCX = motherX + NODE_W / 2;
        const pairSurnames = uniqueSurnames([node.father.person, node.mother.person]);
        const triSurnames = uniqueSurnames([node.person, node.father.person, node.mother.person]);
        lines.push(makeLine(`anc_stem_${node.person.id}`, `M ${childCenterX} ${childY} L ${childCenterX} ${midY}`, lineColor, LINE_STROKE_W, triSurnames));
        lines.push(makeLine(`anc_bar_${node.person.id}`, `M ${fCX} ${midY} L ${mCX} ${midY}`, marriageColor, MARRIAGE_STROKE_W, pairSurnames, { isMarriage: true }));
        lines.push(makeLine(`anc_f_${node.person.id}`, `M ${fCX} ${midY} L ${fCX} ${parentY + NODE_H}`, lineColor, LINE_STROKE_W, uniqueSurnames([node.person, node.father.person])));
        lines.push(makeLine(`anc_m_${node.person.id}`, `M ${mCX} ${midY} L ${mCX} ${parentY + NODE_H}`, lineColor, LINE_STROKE_W, uniqueSurnames([node.person, node.mother.person])));
        if (node.marriageYear) {
          labels.push({
            id: `anc_my_${node.person.id}`,
            x: (fCX + mCX) / 2,
            y: midY - 8,
            text: `m. ${node.marriageYear}`,
            surnames: pairSurnames,
          });
        }
      } else {
        const only = (node.father || node.mother)!;
        const onlyX = nodeLeftEdge + only.relCenterX - NODE_W / 2;
        placeAnc(only, onlyX, parentY, false);
        const oCX = onlyX + NODE_W / 2;
        lines.push(
          makeLine(
            `anc_only_${node.person.id}`,
            `M ${childCenterX} ${childY} L ${childCenterX} ${midY} L ${oCX} ${midY} L ${oCX} ${parentY + NODE_H}`,
            lineColor,
            LINE_STROKE_W,
            uniqueSurnames([node.person, only.person])
          )
        );
      }
    };

    placeAnc(ancRoot, focusX, centerY, true);

    const placeDesc = (node: DescTree, unitCenterX: number, y: number, isRoot: boolean, isSibRoot = false) => {
      const personX = node.spouse ? unitCenterX - node.unitWidth / 2 : unitCenterX - NODE_W / 2;
      cards.push({
        key: isRoot ? `focus_${node.person.id}` : `${isSibRoot ? 'sib' : 'desc'}_${node.person.id}`,
        person: node.person,
        surnameKey: normalizeSurnameKey(node.person.surname),
        x: personX,
        y,
        isFocus: isRoot,
        isSibling: isSibRoot,
        hasHiddenChildren: node.depth === descendantDepth && hasKidsBeyond(node.person),
      });

      let unionX = personX + NODE_W / 2;
      let unionY = y + NODE_H;

      if (node.spouse) {
        const spouseX = personX + NODE_W + SPOUSE_GAP;
        const pairSurnames = uniqueSurnames([node.person, node.spouse]);
        cards.push({
          key: `sp_${node.person.id}_${node.spouse.id}`,
          person: node.spouse,
          surnameKey: normalizeSurnameKey(node.spouse.surname),
          x: spouseX,
          y,
          isSpouseOfFocus: isRoot,
          hasHiddenParents: hasParentsBeyond(node.spouse),
        });
        const barY = y + NODE_H / 2;
        unionX = personX + NODE_W + SPOUSE_GAP / 2;
        unionY = barY;
        lines.push(
          makeLine(
            `sp_bar_${node.person.id}_${node.spouse.id}`,
            `M ${personX + NODE_W} ${barY} L ${spouseX} ${barY}`,
            marriageColor,
            MARRIAGE_STROKE_W,
            pairSurnames,
            { isMarriage: true }
          )
        );
        if (node.marriageYear) {
          labels.push({
            id: `sp_my_${node.person.id}_${node.spouse.id}`,
            x: unionX,
            y: barY - 8,
            text: `m. ${node.marriageYear}`,
            surnames: pairSurnames,
          });
        }
      }

      if (node.children.length === 0) return;

      const childY = y + NODE_H + V_GAP;
      const midY = y + NODE_H + V_GAP / 2;
      const totalKidsW = sumTreesW(node.children);
      let cursor = unitCenterX - totalKidsW / 2;
      const childCenters: number[] = [];

      node.children.forEach((kid, idx) => {
        if (idx > 0) {
          const prev = node.children[idx - 1];
          cursor += prev.isFamily || kid.isFamily ? SIBLING_FAMILY_GAP : SINGLE_SIB_GAP;
        }
        const kidCenterX = cursor + kid.width / 2;
        childCenters.push(kidCenterX);
        placeDesc(kid, kidCenterX, childY, false);
        cursor += kid.width;
      });

      const famSurnames = uniqueSurnames([node.person, node.spouse, ...node.children.map((c) => c.person)]);
      lines.push(makeLine(`desc_stem_${node.person.id}`, `M ${unionX} ${unionY} L ${unionX} ${midY}`, lineColor, LINE_STROKE_W, famSurnames));
      const minCX = Math.min(unionX, ...childCenters);
      const maxCX = Math.max(unionX, ...childCenters);
      lines.push(makeLine(`desc_bar_${node.person.id}`, `M ${minCX} ${midY} L ${maxCX} ${midY}`, lineColor, LINE_STROKE_W, famSurnames));

      node.children.forEach((kid, idx) => {
        const kCX = childCenters[idx];
        const kidPersonX = kid.spouse ? kCX - kid.unitWidth / 2 + NODE_W / 2 : kCX;
        lines.push(
          makeLine(
            `desc_drop_${kid.person.id}`,
            `M ${kCX} ${midY} L ${kidPersonX} ${midY} L ${kidPersonX} ${childY}`,
            lineColor,
            LINE_STROKE_W,
            uniqueSurnames([node.person, node.spouse, kid.person])
          )
        );
      });
    };

    const descRootCenterX = descRoot.spouse
      ? focusX + (NODE_W * 2 + SPOUSE_GAP) / 2
      : focusCenterX;
    placeDesc(descRoot, descRootCenterX, centerY, true);

    // Place left sibling family subtrees (with their spouses and children!)
    const sibAnchorXs: number[] = [];
    if (leftSibs.length > 0) {
      let cursor = descRootCenterX - descRoot.width / 2 - BRANCH_GAP - leftWidth;
      leftSibs.forEach((st, idx) => {
        if (idx > 0) {
          cursor += leftSibs[idx - 1].isFamily || st.isFamily ? SIBLING_FAMILY_GAP : SINGLE_SIB_GAP;
        }
        const cx = cursor + st.width / 2;
        const pCenterX = st.spouse ? cx - st.unitWidth / 2 + NODE_W / 2 : cx;
        sibAnchorXs.push(pCenterX);
        placeDesc(st, cx, centerY, false, true);
        cursor += st.width;
      });
    }

    // Place right sibling family subtrees (with their spouses and children!)
    if (rightSibs.length > 0) {
      let cursor = descRootCenterX + descRoot.width / 2 + BRANCH_GAP;
      rightSibs.forEach((st, idx) => {
        if (idx > 0) {
          cursor += rightSibs[idx - 1].isFamily || st.isFamily ? SIBLING_FAMILY_GAP : SINGLE_SIB_GAP;
        }
        const cx = cursor + st.width / 2;
        const pCenterX = st.spouse ? cx - st.unitWidth / 2 + NODE_W / 2 : cx;
        sibAnchorXs.push(pCenterX);
        placeDesc(st, cx, centerY, false, true);
        cursor += st.width;
      });
    }

    // Connect siblings to shared parent rail cleanly
    if (sibAnchorXs.length > 0) {
      const midY = centerY - V_GAP / 2;
      const allXs = [focusCenterX, ...sibAnchorXs];
      const railSurnames = uniqueSurnames([focus, ...siblingTrees.map((s) => s.person)]);
      lines.push(
        makeLine(
          `sib_rail_${focus.id}`,
          `M ${Math.min(...allXs)} ${midY} L ${Math.max(...allXs)} ${midY}`,
          lineColor,
          LINE_STROKE_W,
          railSurnames
        )
      );
      siblingTrees.forEach((st, idx) => {
        const sx = sibAnchorXs[idx];
        lines.push(
          makeLine(
            `sib_drop_${st.person.id}`,
            `M ${sx} ${midY} L ${sx} ${centerY}`,
            lineColor,
            LINE_STROKE_W,
            uniqueSurnames([st.person])
          )
        );
      });
    }

    // Shift everything so margins are clean and non-negative
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const c of cards) {
      minX = Math.min(minX, c.x);
      maxX = Math.max(maxX, c.x + NODE_W);
      minY = Math.min(minY, c.y);
      maxY = Math.max(maxY, c.y + NODE_H);
    }

    const shiftX = PAD_X - minX;
    const shiftY = PAD_Y - minY;

    const shiftPath = (d: string) =>
      d.replace(/([ML])\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g, (_m, cmd, px, py) => {
        return `${cmd} ${(parseFloat(px) + shiftX).toFixed(1)} ${(parseFloat(py) + shiftY).toFixed(1)}`;
      });

    const shiftedCards = cards.map((c) => ({ ...c, x: c.x + shiftX, y: c.y + shiftY }));
    const shiftedLines = lines.map((l) => {
      const sd = shiftPath(l.d);
      return {
        ...l,
        d: sd,
        minX: l.minX + shiftX,
        maxX: l.maxX + shiftX,
        minY: l.minY + shiftY,
        maxY: l.maxY + shiftY,
      };
    });
    const shiftedLabels = labels.map((lb) => ({ ...lb, x: lb.x + shiftX, y: lb.y + shiftY }));
    const width = Math.max(920, maxX - minX + PAD_X * 2);
    const height = Math.max(460, maxY - minY + PAD_Y * 2);
    const focusCard = shiftedCards.find((c) => c.isFocus);
    const focusCenter = focusCard
      ? { x: focusCard.x + NODE_W / 2, y: focusCard.y + NODE_H / 2 }
      : undefined;

    return {
      width,
      height,
      cards: shiftedCards,
      lines: shiftedLines,
      labels: shiftedLabels,
      genBands: [] as GenBand[],
      focusCenter,
    };
  }, [people, families, focusPersonId, viewMode, ancestorDepth, descendantDepth, isDark]);

  useEffect(() => {
    if (onLayoutFocus && layout.focusCenter) {
      onLayoutFocus({
        x: layout.focusCenter.x,
        y: layout.focusCenter.y,
        width: layout.width,
        height: layout.height,
      });
    }
  }, [onLayoutFocus, layout.focusCenter, layout.width, layout.height]);

  const hlKey = highlightedSurname !== null ? normalizeSurnameKey(highlightedSurname) : null;
  const hlColor = highlightedSurname !== null ? getSurnameHex(highlightedSurname, isDark, surnameColorMap) : null;

  // Viewport culling + LOD when rendering large archives for smooth mobile performance
  const enableCulling = Boolean(cullViewport && layout.cards.length > 100);
  const lowDetail = Boolean(cullViewport && cullViewport.scale < 0.34 && layout.cards.length > 80);

  const visibleCards = useMemo(() => {
    if (!enableCulling || !cullViewport) return layout.cards;
    return layout.cards.filter(
      (c) =>
        c.x + NODE_W >= cullViewport.left &&
        c.x <= cullViewport.right &&
        c.y + NODE_H >= cullViewport.top &&
        c.y <= cullViewport.bottom
    );
  }, [enableCulling, cullViewport, layout.cards]);

  const { normalLines, activeLines } = useMemo(() => {
    const src =
      enableCulling && cullViewport
        ? layout.lines.filter(
            (l) =>
              l.maxX >= cullViewport.left &&
              l.minX <= cullViewport.right &&
              l.maxY >= cullViewport.top &&
              l.minY <= cullViewport.bottom
          )
        : layout.lines;
    if (!hlKey) return { normalLines: src, activeLines: [] as OrthoLine[] };
    const normal: OrthoLine[] = [];
    const active: OrthoLine[] = [];
    for (const l of src) {
      if (l.surnames.includes(hlKey)) active.push(l);
      else normal.push(l);
    }
    return { normalLines: normal, activeLines: active };
  }, [enableCulling, cullViewport, layout.lines, hlKey]);

  const visibleLabels = useMemo(() => {
    if (lowDetail) return [];
    if (!enableCulling || !cullViewport) return layout.labels;
    return layout.labels.filter(
      (lb) =>
        lb.x >= cullViewport.left &&
        lb.x <= cullViewport.right &&
        lb.y >= cullViewport.top &&
        lb.y <= cullViewport.bottom
    );
  }, [lowDetail, enableCulling, cullViewport, layout.labels]);

  return (
    <svg
      ref={svgRef}
      width={canvasWidth}
      height={canvasHeight}
      viewBox={viewBoxStr}
      preserveAspectRatio="xMidYMid meet"
      className="block select-none"
    >
      {/* Subtle alternating generation row bands in All-members view */}
      {layout.genBands.map((band, idx) => (
        <g key={`gb_${band.gen}`}>
          {idx % 2 === 1 && (
            <rect
              x={-2000}
              y={band.y}
              width={layout.width + 4000}
              height={band.height}
              fill={isDark ? 'rgba(255,255,255,0.022)' : 'rgba(28,25,23,0.026)'}
            />
          )}
          <text
            x={18}
            y={band.y + band.height / 2 + 4}
            fill={isDark ? '#6D655C' : '#9C9283'}
            className="font-mono text-[10px] tracking-wider uppercase"
          >
            {band.label}
          </text>
        </g>
      ))}

      {/* Parent-child orthogonal lines & marriage bars */}
      {normalLines.map((line) => (
        <path
          key={line.id}
          d={line.d}
          fill="none"
          stroke={line.stroke}
          strokeWidth={line.strokeWidth}
          strokeOpacity={hlKey ? 0.14 : 1}
          strokeDasharray={line.dashed ? '5 4' : undefined}
          strokeLinecap={line.isMarriage ? 'round' : 'square'}
          shapeRendering={line.isMarriage ? 'geometricPrecision' : 'crispEdges'}
        />
      ))}

      {/* Highlighted surname connector lines drawn ON TOP in full color & extra weight */}
      {hlColor &&
        activeLines.map((line) => (
          <path
            key={`hl_${line.id}`}
            d={line.d}
            fill="none"
            stroke={hlColor}
            strokeWidth={line.isMarriage ? MARRIAGE_STROKE_W + 1.4 : Math.max(2.6, line.strokeWidth + 1.2)}
            strokeOpacity={1}
            strokeDasharray={line.dashed ? '5 4' : undefined}
            strokeLinecap="round"
            shapeRendering="geometricPrecision"
          />
        ))}

      {/* Marriage Year Labels */}
      {visibleLabels.map((lb) => {
        const isHl = hlKey ? lb.surnames.includes(hlKey) : false;
        return (
          <text
            key={lb.id}
            x={lb.x}
            y={lb.y}
            textAnchor="middle"
            fill={isHl && hlColor ? hlColor : isDark ? '#E5C08D' : '#4A2B11'}
            fillOpacity={hlKey && !isHl ? 0.15 : 1}
            className="font-mono text-[9.5px] font-medium tabular-nums"
          >
            {lb.text}
          </text>
        );
      })}

      {/* Person Cards (razor-sharp vector SVG, lean node structure) */}
      {visibleCards.map((card) => {
        const { person } = card;
        const accent = getSurnameHex(person.surname, isDark, surnameColorMap);
        const isMatch = hlKey !== null && card.surnameKey === hlKey;
        const isDimmed = hlKey !== null && !isMatch;

        const bgFill = card.isFocus
          ? isDark ? '#2A241E' : '#FFFDF8'
          : card.isSibling
          ? isDark ? '#1A1714' : '#F4F0E7'
          : isDark ? '#1E1B18' : '#FBF9F5';

        const strokeCol = card.isFocus || isMatch
          ? accent
          : isDark ? '#3D362F' : '#C9BFAF';

        return (
          <g
            key={card.key}
            transform={`translate(${card.x}, ${card.y})`}
            opacity={isDimmed ? 0.2 : 1}
            className="cursor-pointer"
            onClick={() => onSelectPerson(person.id)}
          >
            <rect
              width={NODE_W}
              height={NODE_H}
              rx={7}
              fill={bgFill}
              stroke={strokeCol}
              strokeWidth={card.isFocus ? 2.6 : isMatch ? 2.2 : 1.1}
            />
            <rect x={0} y={0} width={NODE_W} height={4} rx={3} fill={accent} />

            {(() => {
              const nameLines = wrapNameLines(person.fullName, lowDetail ? 20 : 22, 3);
              const lineCount = nameLines.length;
              const fontSizeClass = lowDetail
                ? lineCount >= 3 ? 'font-serif text-[12px] font-semibold' : 'font-serif text-[13.5px] font-semibold'
                : lineCount >= 3 ? 'font-serif text-[11px] font-semibold' : lineCount === 2 ? 'font-serif text-[12px] font-semibold' : 'font-serif text-[13px] font-semibold';
              const lineHeight = lowDetail
                ? (lineCount >= 3 ? 14 : 16)
                : (lineCount >= 3 ? 12.2 : 14);
              const startY = lowDetail
                ? NODE_H / 2 - ((lineCount - 1) * lineHeight) / 2 + 4
                : (lineCount >= 3 ? 17 : lineCount === 2 ? 20 : 26);

              return (
                <text
                  x={10}
                  y={startY}
                  fill={isDark ? '#F2ECE1' : '#1C1917'}
                  className={fontSizeClass}
                >
                  {nameLines.map((ln, idx) => (
                    <tspan key={idx} x={10} dy={idx === 0 ? 0 : lineHeight}>
                      {ln}
                    </tspan>
                  ))}
                </text>
              );
            })()}

            {!lowDetail && (
              <>
                <text
                  x={10}
                  y={55}
                  fill={isDark ? '#ADA59A' : '#57534E'}
                  className="font-mono text-[9.5px] tabular-nums"
                >
                  {getLifeSpanText(person)}
                </text>
                {person.birthPlace && (
                  <text
                    x={10}
                    y={67}
                    fill={isDark ? '#867E74' : '#78716C'}
                    className="font-sans text-[9px]"
                  >
                    {person.birthPlace.split(',')[0].slice(0, 26)}
                  </text>
                )}

                {card.hasHiddenParents && (
                  <g
                    transform={`translate(${NODE_W / 2}, -10)`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectPerson(person.id);
                    }}
                  >
                    <circle r={9} fill={isDark ? '#2A2521' : '#EFEAE0'} stroke={strokeCol} strokeWidth={1} />
                    <text textAnchor="middle" y={3.5} fill={isDark ? '#F2ECE1' : '#1C1917'} className="font-mono text-[10px] font-bold">
                      ↑
                    </text>
                  </g>
                )}

                {card.hasHiddenChildren && (
                  <g
                    transform={`translate(${NODE_W / 2}, ${NODE_H + 10})`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectPerson(person.id);
                    }}
                  >
                    <circle r={9} fill={isDark ? '#2A2521' : '#EFEAE0'} stroke={strokeCol} strokeWidth={1} />
                    <text textAnchor="middle" y={3.5} fill={isDark ? '#F2ECE1' : '#1C1917'} className="font-mono text-[10px] font-bold">
                      ↓
                    </text>
                  </g>
                )}
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
};

export const ClassicTreeView = React.memo(ClassicTreeViewInner);
