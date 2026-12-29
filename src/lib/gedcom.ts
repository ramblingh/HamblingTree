import type { Family, LifeEvent, Person, PersonSex } from '../types';
import {
  cleanAndFormatArchiveRecords,
  findDefaultFocusPersonId,
  isIgnoredMarriageEventType,
  normalizePersonName,
} from './nameFormat';

const MONTHS: Record<string, number> = {
  JAN: 1,
  FEB: 2,
  MAR: 3,
  APR: 4,
  MAY: 5,
  JUN: 6,
  JUL: 7,
  AUG: 8,
  SEP: 9,
  SEPT: 9,
  OCT: 10,
  NOV: 11,
  DEC: 12,
};

const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export function sanitizeId(raw: string, prefix = 'rec'): string {
  const cleaned = raw.replace(/@/g, '').replace(/[^a-zA-Z0-9_-]/g, '_').replace(/^_+|_+$/g, '');
  if (!cleaned) return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
  return cleaned.slice(0, 64);
}

export function parseGedcomDate(raw: string): {
  display: string;
  year?: number;
  month?: number;
  day?: number;
} {
  const display = (raw || '').trim();
  if (!display) return { display: '' };

  const upper = display.toUpperCase();
  const yearMatch = upper.match(/\b(1\d{3}|20\d{2}|[5-9]\d{2})\b/);
  const year = yearMatch ? parseInt(yearMatch[1], 10) : undefined;

  let month: number | undefined;
  let day: number | undefined;

  const dmyMatch = upper.match(/\b(\d{1,2})\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\s+(\d{3,4})\b/);
  const mdyMatch = upper.match(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\s+(\d{1,2}),?\s+(\d{3,4})\b/);
  const isoMatch = upper.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);

  if (dmyMatch) {
    day = parseInt(dmyMatch[1], 10);
    month = MONTHS[dmyMatch[2]];
  } else if (mdyMatch) {
    month = MONTHS[mdyMatch[1]];
    day = parseInt(mdyMatch[2], 10);
  } else if (isoMatch) {
    month = parseInt(isoMatch[2], 10);
    day = parseInt(isoMatch[3], 10);
  } else {
    const monYearMatch = upper.match(/\b(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\s+(\d{3,4})\b/);
    if (monYearMatch) {
      month = MONTHS[monYearMatch[1]];
    }
  }

  if (month !== undefined && (month < 1 || month > 12)) month = undefined;
  if (day !== undefined && (day < 1 || day > 31)) day = undefined;

  return { display, year, month, day };
}

function parseName(raw: string): { givenName: string; surname: string; fullName: string } {
  const cleaned = (raw || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return { givenName: '', surname: '', fullName: '' };
  const slashMatch = cleaned.match(/^(.*?)\/(.*?)\/(.*)$/);
  if (slashMatch) {
    const rawGiven = `${slashMatch[1]} ${slashMatch[3]}`.replace(/\s+/g, ' ').trim();
    const rawSurname = slashMatch[2].trim();
    return normalizePersonName(rawGiven, rawSurname);
  }
  const parts = cleaned.split(' ');
  if (parts.length > 1) {
    const rawSurname = parts[parts.length - 1];
    const rawGiven = parts.slice(0, -1).join(' ');
    return normalizePersonName(rawGiven, rawSurname);
  }
  return normalizePersonName(cleaned, '');
}

interface GedNode {
  level: number;
  xref?: string;
  tag: string;
  value: string;
  children: GedNode[];
}

function parseGedcomTree(text: string): GedNode[] {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  const root: GedNode[] = [];
  const stack: GedNode[] = [];

  for (const line of lines) {
    const match = line.match(/^(\d+)\s+(?:(@[^@]+@)\s+)?([A-Za-z0-9_]+)(?:\s(.*))?$/);
    if (!match) continue;
    const level = parseInt(match[1], 10);
    const xref = match[2];
    const tag = match[3].toUpperCase();
    const value = (match[4] || '').trim();

    if ((tag === 'CONT' || tag === 'CONC') && stack.length > 0) {
      const parent = stack[stack.length - 1];
      parent.value = tag === 'CONT' ? `${parent.value}\n${value}` : `${parent.value}${value}`;
      continue;
    }

    const node: GedNode = { level, xref, tag, value, children: [] };
    while (stack.length > 0 && stack[stack.length - 1].level >= level) {
      stack.pop();
    }
    if (stack.length === 0) {
      root.push(node);
    } else {
      stack[stack.length - 1].children.push(node);
    }
    stack.push(node);
  }
  return root;
}

function findChild(node: GedNode, tag: string): GedNode | undefined {
  return node.children.find((c) => c.tag === tag);
}

function findChildren(node: GedNode, tag: string): GedNode[] {
  return node.children.filter((c) => c.tag === tag);
}

function parseCoords(eventNode?: GedNode): { lat?: number; lng?: number } {
  if (!eventNode) return {};
  const plac = findChild(eventNode, 'PLAC');
  const mapNode = plac ? findChild(plac, 'MAP') : findChild(eventNode, 'MAP');
  if (!mapNode) return {};
  const latRaw = findChild(mapNode, 'LATI')?.value || '';
  const lngRaw = findChild(mapNode, 'LONG')?.value || '';
  const parseCoord = (v: string, negChar: string): number | undefined => {
    const cleaned = v.trim().toUpperCase();
    if (!cleaned) return undefined;
    const num = parseFloat(cleaned.replace(/[NSEW]/g, ''));
    if (Number.isNaN(num)) return undefined;
    return cleaned.startsWith(negChar) ? -Math.abs(num) : num;
  };
  return {
    lat: parseCoord(latRaw, 'S'),
    lng: parseCoord(lngRaw, 'W'),
  };
}

export interface GedcomParseResult {
  people: Person[];
  families: Family[];
  warnings: string[];
  suggestedTitle: string;
  rootPersonId: string;
  surnameCounts: { surname: string; count: number }[];
  earliestYear?: number;
  latestYear?: number;
}

export function parseGedcomFile(content: string, uploaderUid = 'pending'): GedcomParseResult {
  const nodes = parseGedcomTree(content);
  const warnings: string[] = [];
  const indiIdMap = new Map<string, string>();
  const famIdMap = new Map<string, string>();

  // First pass: map raw xrefs to safe unique IDs
  const usedIds = new Set<string>();
  const claimId = (raw: string, prefix: string): string => {
    let base = sanitizeId(raw, prefix);
    if (!usedIds.has(base)) {
      usedIds.add(base);
      return base;
    }
    let idx = 2;
    while (usedIds.has(`${base}_${idx}`)) idx++;
    const next = `${base}_${idx}`;
    usedIds.add(next);
    return next;
  };

  for (const node of nodes) {
    if (node.tag === 'INDI' && node.xref) {
      indiIdMap.set(node.xref, claimId(node.xref, 'I'));
    } else if (node.tag === 'FAM' && node.xref) {
      famIdMap.set(node.xref, claimId(node.xref, 'F'));
    }
  }

  const people: Person[] = [];
  const families: Family[] = [];

  for (const node of nodes) {
    if (node.tag === 'INDI' && node.xref) {
      const id = indiIdMap.get(node.xref)!;
      const nameNode = findChild(node, 'NAME');
      const { givenName, surname, fullName } = parseName(nameNode?.value || 'Unknown');
      const sexRaw = (findChild(node, 'SEX')?.value || 'U').toUpperCase();
      const sex: PersonSex = sexRaw === 'M' || sexRaw === 'F' || sexRaw === 'X' ? sexRaw : 'U';

      const birt = findChild(node, 'BIRT');
      const birthParsed = parseGedcomDate(findChild(birt || node, 'DATE')?.value && birt ? findChild(birt, 'DATE')!.value : '');
      const birthPlace = birt ? findChild(birt, 'PLAC')?.value || '' : '';
      const birthCoords = parseCoords(birt);

      const buri = findChild(node, 'BURI');
      const burialPlace = buri ? findChild(buri, 'PLAC')?.value || '' : '';

      const deatNodes = findChildren(node, 'DEAT');
      const buriNorm = burialPlace.trim().toLowerCase();
      const deat =
        deatNodes.length <= 1
          ? deatNodes[0]
          : [...deatNodes].sort((a, b) => {
              const aPlace = (findChild(a, 'PLAC')?.value || '').trim();
              const bPlace = (findChild(b, 'PLAC')?.value || '').trim();
              const aIsBurial = Boolean(buriNorm && aPlace.toLowerCase() === buriNorm);
              const bIsBurial = Boolean(buriNorm && bPlace.toLowerCase() === buriNorm);
              const aScore =
                (findChild(a, 'DATE')?.value ? 4 : 0) +
                (aPlace ? 2 : 0) +
                (aPlace && !aIsBurial ? 3 : 0);
              const bScore =
                (findChild(b, 'DATE')?.value ? 4 : 0) +
                (bPlace ? 2 : 0) +
                (bPlace && !bIsBurial ? 3 : 0);
              return bScore - aScore;
            })[0];
      const deathParsed = parseGedcomDate(deat ? findChild(deat, 'DATE')?.value || '' : '');
      const deathPlace = deat ? findChild(deat, 'PLAC')?.value || '' : '';
      const deathCoords = parseCoords(deat);

      const occuNodes = findChildren(node, 'OCCU');
      const occupation = occuNodes.map((o) => o.value).filter(Boolean).join('; ').slice(0, 200);

      const noteNodes = findChildren(node, 'NOTE');
      const notes = noteNodes.map((n) => n.value).filter(Boolean).join('\n\n').slice(0, 8000);

      const sourNodes = findChildren(node, 'SOUR');
      const sources = sourNodes
        .map((s) => {
          const titl = findChild(s, 'TITL')?.value;
          const page = findChild(s, 'PAGE')?.value;
          return [s.value, titl, page].filter(Boolean).join(' — ');
        })
        .filter(Boolean)
        .join('\n')
        .slice(0, 4000);

      const famc = findChild(node, 'FAMC')?.value;
      const parentFamilyId = famc && famIdMap.has(famc) ? famIdMap.get(famc)! : '';
      const spouseFamilyIds = findChildren(node, 'FAMS')
        .map((f) => famIdMap.get(f.value) || '')
        .filter(Boolean)
        .slice(0, 20);

      // Additional custom events
      const events: LifeEvent[] = [];
      const eventTags: { tag: string; label: string }[] = [
        { tag: 'CHR', label: 'Christening' },
        { tag: 'BAPM', label: 'Baptism' },
        { tag: 'RESI', label: 'Residence' },
        { tag: 'EMIG', label: 'Emigration' },
        { tag: 'IMMI', label: 'Immigration' },
        { tag: 'NATU', label: 'Naturalization' },
        { tag: 'CENS', label: 'Census' },
        { tag: 'EDUC', label: 'Education' },
        { tag: 'EVEN', label: 'Event' },
        { tag: 'BURI', label: 'Burial' },
        { tag: 'GRAD', label: 'Graduation' },
        { tag: 'MILI', label: 'Military Service' },
      ];
      let evIdx = 1;
      for (const { tag, label } of eventTags) {
        for (const evNode of findChildren(node, tag)) {
          const evDate = parseGedcomDate(findChild(evNode, 'DATE')?.value || '');
          const evPlace = findChild(evNode, 'PLAC')?.value || '';
          const evType = findChild(evNode, 'TYPE')?.value || label;
          if (isIgnoredMarriageEventType(evType)) continue;
          const evDesc = [evNode.value, findChild(evNode, 'NOTE')?.value].filter(Boolean).join(' — ');
          if (evDate.display || evPlace || evDesc) {
            events.push({
              id: `ev_${id}_${evIdx++}`,
              type: evType.slice(0, 60),
              date: evDate.display.slice(0, 80),
              ...(evDate.year ? { year: evDate.year } : {}),
              ...(evDate.month ? { month: evDate.month } : {}),
              ...(evDate.day ? { day: evDate.day } : {}),
              place: evPlace.slice(0, 240),
              description: evDesc.slice(0, 600),
            });
          }
          if (events.length >= 40) break;
        }
        if (events.length >= 40) break;
      }

      people.push({
        id,
        gedcomId: node.xref.slice(0, 64),
        givenName: givenName.slice(0, 160),
        surname: surname.slice(0, 120),
        fullName: fullName.slice(0, 280),
        sex,
        birthDate: birthParsed.display.slice(0, 80),
        ...(birthParsed.year ? { birthYear: birthParsed.year } : {}),
        ...(birthParsed.month ? { birthMonth: birthParsed.month } : {}),
        ...(birthParsed.day ? { birthDay: birthParsed.day } : {}),
        birthPlace: birthPlace.slice(0, 240),
        ...(birthCoords.lat !== undefined ? { birthLat: birthCoords.lat } : {}),
        ...(birthCoords.lng !== undefined ? { birthLng: birthCoords.lng } : {}),
        deathDate: deathParsed.display.slice(0, 80),
        ...(deathParsed.year ? { deathYear: deathParsed.year } : {}),
        ...(deathParsed.month ? { deathMonth: deathParsed.month } : {}),
        ...(deathParsed.day ? { deathDay: deathParsed.day } : {}),
        deathPlace: deathPlace.slice(0, 240),
        ...(deathCoords.lat !== undefined ? { deathLat: deathCoords.lat } : {}),
        ...(deathCoords.lng !== undefined ? { deathLng: deathCoords.lng } : {}),
        burialPlace: burialPlace.slice(0, 240),
        occupation,
        biography: '',
        notes,
        sources,
        avatarUrl: '',
        parentFamilyId,
        spouseFamilyIds,
        events,
        updatedBy: uploaderUid,
      });
    } else if (node.tag === 'FAM' && node.xref) {
      const id = famIdMap.get(node.xref)!;
      const husbXref = findChild(node, 'HUSB')?.value;
      const wifeXref = findChild(node, 'WIFE')?.value;
      const husbandId = husbXref && indiIdMap.has(husbXref) ? indiIdMap.get(husbXref)! : '';
      const wifeId = wifeXref && indiIdMap.has(wifeXref) ? indiIdMap.get(wifeXref)! : '';
      const childIds = findChildren(node, 'CHIL')
        .map((c) => indiIdMap.get(c.value) || '')
        .filter(Boolean)
        .slice(0, 40);

      const marr = findChild(node, 'MARR');
      const marrParsed = parseGedcomDate(marr ? findChild(marr, 'DATE')?.value || '' : '');
      const marriagePlace = marr ? findChild(marr, 'PLAC')?.value || '' : '';
      const marrCoords = parseCoords(marr);

      const div = findChild(node, 'DIV');
      const divorceDate = div ? findChild(div, 'DATE')?.value || '' : '';
      const notes = findChildren(node, 'NOTE').map((n) => n.value).filter(Boolean).join('\n').slice(0, 4000);

      families.push({
        id,
        gedcomId: node.xref.slice(0, 64),
        husbandId,
        wifeId,
        childIds,
        marriageDate: marrParsed.display.slice(0, 80),
        ...(marrParsed.year ? { marriageYear: marrParsed.year } : {}),
        ...(marrParsed.month ? { marriageMonth: marrParsed.month } : {}),
        ...(marrParsed.day ? { marriageDay: marrParsed.day } : {}),
        marriagePlace: marriagePlace.slice(0, 240),
        ...(marrCoords.lat !== undefined ? { marriageLat: marrCoords.lat } : {}),
        ...(marrCoords.lng !== undefined ? { marriageLng: marrCoords.lng } : {}),
        divorceDate: divorceDate.slice(0, 80),
        notes,
        updatedBy: uploaderUid,
      });
    }
  }

  // Ensure reciprocal parent/spouse references even if GEDCOM omitted FAMC/FAMS
  const peopleById = new Map(people.map((p) => [p.id, p]));
  for (const fam of families) {
    if (fam.husbandId && peopleById.has(fam.husbandId)) {
      const h = peopleById.get(fam.husbandId)!;
      if (!h.spouseFamilyIds.includes(fam.id) && h.spouseFamilyIds.length < 20) {
        h.spouseFamilyIds.push(fam.id);
      }
    }
    if (fam.wifeId && peopleById.has(fam.wifeId)) {
      const w = peopleById.get(fam.wifeId)!;
      if (!w.spouseFamilyIds.includes(fam.id) && w.spouseFamilyIds.length < 20) {
        w.spouseFamilyIds.push(fam.id);
      }
    }
    for (const cid of fam.childIds) {
      const child = peopleById.get(cid);
      if (child && !child.parentFamilyId) {
        child.parentFamilyId = fam.id;
      }
    }
  }

  // Remove anyone without a real recorded first name (blank or '?'), keeping first-name-only entries,
  // and ensure every remaining name is formatted cleanly in Title Case.
  const cleaned = cleanAndFormatArchiveRecords(people, families);
  const finalPeople = cleaned.people;
  const finalFamilies = cleaned.families;

  if (finalPeople.length === 0) {
    warnings.push('No valid individual (INDI) records with a first name were detected. Make sure this is a standard .ged / .gedcom file.');
  }

  // Compute surname frequencies and year span
  const surnameMap = new Map<string, number>();
  let earliestYear: number | undefined;
  let latestYear: number | undefined;

  for (const p of finalPeople) {
    if (p.surname) {
      surnameMap.set(p.surname, (surnameMap.get(p.surname) || 0) + 1);
    }
    if (p.birthYear) {
      earliestYear = earliestYear === undefined ? p.birthYear : Math.min(earliestYear, p.birthYear);
      latestYear = latestYear === undefined ? p.birthYear : Math.max(latestYear, p.birthYear);
    }
    if (p.deathYear) {
      latestYear = latestYear === undefined ? p.deathYear : Math.max(latestYear, p.deathYear);
    }
  }

  const surnameCounts = [...surnameMap.entries()]
    .map(([surname, count]) => ({ surname, count }))
    .sort((a, b) => b.count - a.count || a.surname.localeCompare(b.surname));

  const suggestedTitle = 'The Hambling Family Archive';

  // Automatically center on Raphael (Rafi) Hambling if present
  const sortedByBirthDesc = [...finalPeople]
    .filter((p) => p.birthYear && p.parentFamilyId)
    .sort((a, b) => (b.birthYear || 0) - (a.birthYear || 0));
  const rootPersonId = findDefaultFocusPersonId(finalPeople, sortedByBirthDesc[0]?.id);

  return {
    people: finalPeople,
    families: finalFamilies,
    warnings,
    suggestedTitle,
    rootPersonId,
    surnameCounts,
    earliestYear,
    latestYear,
  };
}

function wrapGedcomNote(level: number, tag: string, text: string): string[] {
  const lines: string[] = [];
  const paragraphs = text.replace(/\r/g, '').split('\n');
  paragraphs.forEach((para, idx) => {
    const prefixTag = idx === 0 ? `${level} ${tag}` : `${level + 1} CONT`;
    if (para.length <= 200) {
      lines.push(`${prefixTag} ${para}`.trimEnd());
    } else {
      let remaining = para;
      let firstChunk = true;
      while (remaining.length > 0) {
        const chunk = remaining.slice(0, 200);
        remaining = remaining.slice(200);
        if (firstChunk) {
          lines.push(`${prefixTag} ${chunk}`);
          firstChunk = false;
        } else {
          lines.push(`${level + 1} CONC ${chunk}`);
        }
      }
    }
  });
  return lines;
}

export function exportToGedcom(
  people: Person[],
  families: Family[],
  treeTitle = 'The Hambling Family Archive'
): string {
  const now = new Date();
  const dateStr = `${now.getDate()} ${MONTH_NAMES[now.getMonth()]} ${now.getFullYear()}`;
  const lines: string[] = [
    '0 HEAD',
    '1 SOUR HEIRLOOM_ARCHIVE',
    `2 NAME ${treeTitle}`,
    `1 DATE ${dateStr}`,
    '1 GEDC',
    '2 VERS 5.5.1',
    '2 FORM LINEAGE-LINKED',
    '1 CHAR UTF-8',
  ];

  const indiXref = new Map<string, string>();
  const famXref = new Map<string, string>();
  people.forEach((p, i) => {
    indiXref.set(p.id, p.gedcomId && /^@.+@$/.test(p.gedcomId) ? p.gedcomId : `@I${i + 1}@`);
  });
  families.forEach((f, i) => {
    famXref.set(f.id, f.gedcomId && /^@.+@$/.test(f.gedcomId) ? f.gedcomId : `@F${i + 1}@`);
  });

  for (const p of people) {
    const xref = indiXref.get(p.id)!;
    lines.push(`0 ${xref} INDI`);
    const formattedName = p.surname
      ? `${p.givenName} /${p.surname}/`.trim()
      : p.fullName;
    lines.push(`1 NAME ${formattedName}`);
    if (p.givenName) lines.push(`2 GIVN ${p.givenName}`);
    if (p.surname) lines.push(`2 SURN ${p.surname}`);
    if (p.sex === 'M' || p.sex === 'F' || p.sex === 'X') {
      lines.push(`1 SEX ${p.sex}`);
    }
    if (p.birthDate || p.birthPlace || (p.birthLat !== undefined && p.birthLng !== undefined)) {
      lines.push('1 BIRT');
      if (p.birthDate) lines.push(`2 DATE ${p.birthDate}`);
      if (p.birthPlace) {
        lines.push(`2 PLAC ${p.birthPlace}`);
        if (p.birthLat !== undefined && p.birthLng !== undefined) {
          lines.push('3 MAP');
          lines.push(`4 LATI ${p.birthLat >= 0 ? 'N' : 'S'}${Math.abs(p.birthLat).toFixed(5)}`);
          lines.push(`4 LONG ${p.birthLng >= 0 ? 'E' : 'W'}${Math.abs(p.birthLng).toFixed(5)}`);
        }
      }
    }
    if (p.deathDate || p.deathPlace || (p.deathLat !== undefined && p.deathLng !== undefined)) {
      lines.push('1 DEAT');
      if (p.deathDate) lines.push(`2 DATE ${p.deathDate}`);
      if (p.deathPlace) {
        lines.push(`2 PLAC ${p.deathPlace}`);
        if (p.deathLat !== undefined && p.deathLng !== undefined) {
          lines.push('3 MAP');
          lines.push(`4 LATI ${p.deathLat >= 0 ? 'N' : 'S'}${Math.abs(p.deathLat).toFixed(5)}`);
          lines.push(`4 LONG ${p.deathLng >= 0 ? 'E' : 'W'}${Math.abs(p.deathLng).toFixed(5)}`);
        }
      }
    }
    if (p.burialPlace) {
      lines.push('1 BURI');
      lines.push(`2 PLAC ${p.burialPlace}`);
    }
    if (p.occupation) {
      lines.push(`1 OCCU ${p.occupation}`);
    }
    for (const ev of p.events || []) {
      lines.push('1 EVEN');
      if (ev.type) lines.push(`2 TYPE ${ev.type}`);
      if (ev.date) lines.push(`2 DATE ${ev.date}`);
      if (ev.place) lines.push(`2 PLAC ${ev.place}`);
      if (ev.description) lines.push(...wrapGedcomNote(2, 'NOTE', ev.description));
    }
    if (p.parentFamilyId && famXref.has(p.parentFamilyId)) {
      lines.push(`1 FAMC ${famXref.get(p.parentFamilyId)}`);
    }
    for (const sfid of p.spouseFamilyIds || []) {
      if (famXref.has(sfid)) {
        lines.push(`1 FAMS ${famXref.get(sfid)}`);
      }
    }
    const combinedNotes = [p.biography, p.notes].filter(Boolean).join('\n\n');
    if (combinedNotes) {
      lines.push(...wrapGedcomNote(1, 'NOTE', combinedNotes));
    }
  }

  for (const f of families) {
    const xref = famXref.get(f.id)!;
    lines.push(`0 ${xref} FAM`);
    if (f.husbandId && indiXref.has(f.husbandId)) {
      lines.push(`1 HUSB ${indiXref.get(f.husbandId)}`);
    }
    if (f.wifeId && indiXref.has(f.wifeId)) {
      lines.push(`1 WIFE ${indiXref.get(f.wifeId)}`);
    }
    for (const cid of f.childIds || []) {
      if (indiXref.has(cid)) {
        lines.push(`1 CHIL ${indiXref.get(cid)}`);
      }
    }
    if (f.marriageDate || f.marriagePlace) {
      lines.push('1 MARR');
      if (f.marriageDate) lines.push(`2 DATE ${f.marriageDate}`);
      if (f.marriagePlace) {
        lines.push(`2 PLAC ${f.marriagePlace}`);
        if (f.marriageLat !== undefined && f.marriageLng !== undefined) {
          lines.push('3 MAP');
          lines.push(`4 LATI ${f.marriageLat >= 0 ? 'N' : 'S'}${Math.abs(f.marriageLat).toFixed(5)}`);
          lines.push(`4 LONG ${f.marriageLng >= 0 ? 'E' : 'W'}${Math.abs(f.marriageLng).toFixed(5)}`);
        }
      }
    }
    if (f.divorceDate) {
      lines.push('1 DIV');
      lines.push(`2 DATE ${f.divorceDate}`);
    }
    if (f.notes) {
      lines.push(...wrapGedcomNote(1, 'NOTE', f.notes));
    }
  }

  lines.push('0 TRLR');
  return lines.join('\r\n');
}

export function triggerGedcomDownload(content: string, fileName = 'heirloom-archive.ged'): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.endsWith('.ged') ? fileName : `${fileName}.ged`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
