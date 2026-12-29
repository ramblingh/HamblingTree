import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { normalizePersonName } from './nameFormat';
import type {
  ArchiveDocument,
  ArchiveState,
  Attachment,
  Family,
  Person,
} from '../types';

const ARCHIVE_STATE_DOC = doc(db, 'archive', 'state');
const PAGE_SIZE = 500;
const MAX_PAGES = 40; // Supports up to 20,000 records per collection

function cleanString(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

function cleanOptionalNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return undefined;
}

export function sanitizePersonPayload(person: Person, uid: string): Record<string, unknown> {
  const normalized = normalizePersonName(person.givenName, person.surname);
  const fullName = normalized.fullName || normalizePersonName(person.fullName, '').fullName || 'Unnamed';
  const payload: Record<string, unknown> = {
    id: cleanString(person.id, 128),
    gedcomId: cleanString(person.gedcomId || '', 64),
    givenName: cleanString(normalized.givenName || fullName, 160),
    surname: cleanString(normalized.surname, 120),
    fullName: cleanString(fullName, 280),
    sex: person.sex === 'M' || person.sex === 'F' || person.sex === 'X' ? person.sex : 'U',
    birthDate: cleanString(person.birthDate, 80),
    birthPlace: cleanString(person.birthPlace, 240),
    deathDate: cleanString(person.deathDate, 80),
    deathPlace: cleanString(person.deathPlace, 240),
    burialPlace: cleanString(person.burialPlace, 240),
    occupation: cleanString(person.occupation, 200),
    biography: cleanString(person.biography, 8000),
    notes: cleanString(person.notes, 8000),
    avatarUrl: cleanString(person.avatarUrl, 1000),
    parentFamilyId: cleanString(person.parentFamilyId, 128),
    spouseFamilyIds: (person.spouseFamilyIds || []).filter((id) => typeof id === 'string' && id.length > 0).slice(0, 20),
    events: (person.events || []).slice(0, 40).map((ev) => ({
      id: cleanString(ev.id || `ev_${Date.now()}`, 64),
      type: cleanString(ev.type || 'Event', 60),
      date: cleanString(ev.date || '', 80),
      ...(cleanOptionalNumber(ev.year) !== undefined ? { year: ev.year } : {}),
      ...(cleanOptionalNumber(ev.month) !== undefined ? { month: ev.month } : {}),
      ...(cleanOptionalNumber(ev.day) !== undefined ? { day: ev.day } : {}),
      place: cleanString(ev.place || '', 240),
      description: cleanString(ev.description || '', 600),
    })),
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  };

  if (cleanOptionalNumber(person.birthYear) !== undefined) payload.birthYear = person.birthYear;
  if (cleanOptionalNumber(person.birthMonth) !== undefined) payload.birthMonth = person.birthMonth;
  if (cleanOptionalNumber(person.birthDay) !== undefined) payload.birthDay = person.birthDay;
  if (cleanOptionalNumber(person.birthLat) !== undefined) payload.birthLat = person.birthLat;
  if (cleanOptionalNumber(person.birthLng) !== undefined) payload.birthLng = person.birthLng;
  if (cleanOptionalNumber(person.deathYear) !== undefined) payload.deathYear = person.deathYear;
  if (cleanOptionalNumber(person.deathMonth) !== undefined) payload.deathMonth = person.deathMonth;
  if (cleanOptionalNumber(person.deathDay) !== undefined) payload.deathDay = person.deathDay;
  if (cleanOptionalNumber(person.deathLat) !== undefined) payload.deathLat = person.deathLat;
  if (cleanOptionalNumber(person.deathLng) !== undefined) payload.deathLng = person.deathLng;

  return payload;
}

export function sanitizeFamilyPayload(family: Family, uid: string): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: cleanString(family.id, 128),
    gedcomId: cleanString(family.gedcomId || '', 64),
    husbandId: cleanString(family.husbandId, 128),
    wifeId: cleanString(family.wifeId, 128),
    childIds: (family.childIds || []).filter((id) => typeof id === 'string' && id.length > 0).slice(0, 40),
    marriageDate: cleanString(family.marriageDate, 80),
    marriagePlace: cleanString(family.marriagePlace, 240),
    divorceDate: cleanString(family.divorceDate, 80),
    notes: cleanString(family.notes, 4000),
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  };

  if (cleanOptionalNumber(family.marriageYear) !== undefined) payload.marriageYear = family.marriageYear;
  if (cleanOptionalNumber(family.marriageMonth) !== undefined) payload.marriageMonth = family.marriageMonth;
  if (cleanOptionalNumber(family.marriageDay) !== undefined) payload.marriageDay = family.marriageDay;
  if (cleanOptionalNumber(family.marriageLat) !== undefined) payload.marriageLat = family.marriageLat;
  if (cleanOptionalNumber(family.marriageLng) !== undefined) payload.marriageLng = family.marriageLng;

  return payload;
}

export async function fetchArchiveState(): Promise<ArchiveState | null> {
  try {
    const snap = await getDoc(ARCHIVE_STATE_DOC);
    if (!snap.exists()) return null;
    return snap.data() as ArchiveState;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'archive/state');
  }
}

async function fetchAllPaginated(collectionName: string): Promise<QueryDocumentSnapshot[]> {
  const colRef = collection(db, collectionName);
  const allDocs: QueryDocumentSnapshot[] = [];
  let cursor: QueryDocumentSnapshot | null = null;

  for (let page = 0; page < MAX_PAGES; page++) {
    const q: Query<DocumentData> = cursor
      ? query(colRef, orderBy(documentId()), startAfter(cursor), limit(PAGE_SIZE))
      : query(colRef, orderBy(documentId()), limit(PAGE_SIZE));
    const snap: QuerySnapshot<DocumentData> = await getDocs(q);
    if (snap.empty) break;
    allDocs.push(...snap.docs);
    if (snap.docs.length < PAGE_SIZE) break;
    cursor = snap.docs[snap.docs.length - 1];
  }
  return allDocs;
}

export async function fetchAllPeople(): Promise<Person[]> {
  try {
    const docs = await fetchAllPaginated('people');
    return docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Person, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'people');
  }
}

export async function fetchAllFamilies(): Promise<Family[]> {
  try {
    const docs = await fetchAllPaginated('families');
    return docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Family, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'families');
  }
}

export async function importAndLockArchive(params: {
  people: Person[];
  families: Family[];
  treeTitle: string;
  rootPersonId: string;
  ownerUid: string;
}): Promise<void> {
  const { people, families, treeTitle, rootPersonId, ownerUid } = params;

  // Step 1: Ensure archive state doc exists while importing
  try {
    const stateSnap = await getDoc(ARCHIVE_STATE_DOC);
    if (!stateSnap.exists()) {
      await setDoc(ARCHIVE_STATE_DOC, {
        initialized: false,
        locked: false,
        treeTitle: cleanString(treeTitle, 120) || 'The Hambling Family Archive',
        ownerUid,
        personCount: 0,
        familyCount: 0,
        rootPersonId: cleanString(rootPersonId, 128),
        importedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'archive/state');
  }

  // Step 2: Batch write people & families (<= 350 per batch)
  const ops: { ref: ReturnType<typeof doc>; data: Record<string, unknown> }[] = [];
  for (const p of people) {
    ops.push({
      ref: doc(db, 'people', p.id),
      data: sanitizePersonPayload(p, ownerUid),
    });
  }
  for (const f of families) {
    ops.push({
      ref: doc(db, 'families', f.id),
      data: sanitizeFamilyPayload(f, ownerUid),
    });
  }

  const chunkSize = 350;
  for (let i = 0; i < ops.length; i += chunkSize) {
    const batch = writeBatch(db);
    const slice = ops.slice(i, i + chunkSize);
    for (const op of slice) {
      batch.set(op.ref, op.data);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'people/families batch');
    }
  }

  // Step 3: Lock archive/state after publishing
  try {
    await setDoc(ARCHIVE_STATE_DOC, {
      initialized: true,
      locked: true,
      treeTitle: cleanString(treeTitle, 120) || 'The Hambling Family Archive',
      ownerUid,
      personCount: people.length,
      familyCount: families.length,
      rootPersonId: cleanString(rootPersonId, 128),
      importedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'archive/state');
  }
}

export async function savePerson(person: Person, uid: string): Promise<void> {
  try {
    await setDoc(doc(db, 'people', person.id), sanitizePersonPayload(person, uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `people/${person.id}`);
  }
}

export async function saveFamily(family: Family, uid: string): Promise<void> {
  try {
    await setDoc(doc(db, 'families', family.id), sanitizeFamilyPayload(family, uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `families/${family.id}`);
  }
}

export async function deletePersonRecord(personId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'people', personId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `people/${personId}`);
  }
}

export async function updateArchiveTitle(title: string, rootPersonId?: string): Promise<void> {
  try {
    const updates: Record<string, unknown> = {
      treeTitle: cleanString(title, 120) || 'The Hambling Family Archive',
      updatedAt: serverTimestamp(),
    };
    if (rootPersonId !== undefined) {
      updates.rootPersonId = cleanString(rootPersonId, 128);
    }
    await updateDoc(ARCHIVE_STATE_DOC, updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'archive/state');
  }
}

export async function unlockAndResetArchive(
  existingPeople: Person[],
  existingFamilies: Family[]
): Promise<void> {
  const refs = [
    ...existingPeople.map((p) => doc(db, 'people', p.id)),
    ...existingFamilies.map((f) => doc(db, 'families', f.id)),
  ];
  const chunkSize = 350;
  for (let i = 0; i < refs.length; i += chunkSize) {
    const batch = writeBatch(db);
    refs.slice(i, i + chunkSize).forEach((r) => batch.delete(r));
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'people/families reset');
    }
  }
  try {
    await updateDoc(ARCHIVE_STATE_DOC, {
      initialized: false,
      locked: false,
      personCount: 0,
      familyCount: 0,
      rootPersonId: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'archive/state');
  }
}

export async function fetchPersonAttachments(personId: string): Promise<Attachment[]> {
  try {
    const q = query(collection(db, 'people', personId, 'attachments'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Attachment, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `people/${personId}/attachments`);
  }
}

export async function savePersonAttachment(
  personId: string,
  attachment: Attachment,
  uid: string
): Promise<void> {
  try {
    await setDoc(doc(db, 'people', personId, 'attachments', attachment.id), {
      id: cleanString(attachment.id, 128),
      title: cleanString(attachment.title, 180) || 'Untitled Attachment',
      kind: attachment.kind,
      dateLabel: cleanString(attachment.dateLabel, 80),
      caption: cleanString(attachment.caption, 1000),
      externalUrl: cleanString(attachment.externalUrl, 1200),
      thumbnailDataUrl: cleanString(attachment.thumbnailDataUrl, 180000),
      uploadedAt: serverTimestamp(),
      uploadedBy: uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `people/${personId}/attachments/${attachment.id}`);
  }
}

export async function deletePersonAttachment(personId: string, attachmentId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'people', personId, 'attachments', attachmentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `people/${personId}/attachments/${attachmentId}`);
  }
}

const DOC_CHUNK_SIZE = 440000; // stays comfortably under 450,000 char rule cap
const MAX_DOC_CHUNKS = 6;
const fullDocDataCache = new Map<string, string>();

export async function fetchAllDocuments(): Promise<ArchiveDocument[]> {
  try {
    const q = query(collection(db, 'documents'), limit(300));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ArchiveDocument, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'documents');
  }
}

export async function fetchDocumentFullDataUrl(docMeta: ArchiveDocument): Promise<string> {
  if (fullDocDataCache.has(docMeta.id)) {
    return fullDocDataCache.get(docMeta.id)!;
  }
  if (!docMeta.chunkCount || docMeta.chunkCount <= 0) {
    return docMeta.thumbnailDataUrl || '';
  }
  try {
    const snap = await getDocs(query(collection(db, 'documents', docMeta.id, 'chunks'), limit(MAX_DOC_CHUNKS)));
    const chunks = snap.docs
      .map((d) => d.data() as { index: number; data: string })
      .sort((a, b) => a.index - b.index);
    const assembled = chunks.map((c) => c.data).join('');
    if (assembled) {
      fullDocDataCache.set(docMeta.id, assembled);
      return assembled;
    }
    return docMeta.thumbnailDataUrl || '';
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `documents/${docMeta.id}/chunks`);
  }
}

export async function uploadArchiveDocument(params: {
  id: string;
  title: string;
  eventType: string;
  dateLabel: string;
  notes: string;
  linkedPersonIds: string[];
  externalUrl: string;
  thumbnailDataUrl: string;
  fullDataUrl: string;
  mimeType: string;
  fileName: string;
  uid: string;
}): Promise<ArchiveDocument> {
  const {
    id,
    title,
    eventType,
    dateLabel,
    notes,
    linkedPersonIds,
    externalUrl,
    thumbnailDataUrl,
    fullDataUrl,
    mimeType,
    fileName,
    uid,
  } = params;

  const cleanId = cleanString(id, 128);
  const cleanLinks = [...new Set(linkedPersonIds.filter((x) => typeof x === 'string' && x.length > 0))].slice(0, 10);
  if (cleanLinks.length === 0) {
    throw new Error('Link this document to at least one person.');
  }

  const safeFullData = fullDataUrl || '';
  const chunks: string[] = [];
  if (safeFullData.length > 0) {
    for (let i = 0; i < safeFullData.length; i += DOC_CHUNK_SIZE) {
      chunks.push(safeFullData.slice(i, i + DOC_CHUNK_SIZE));
    }
    if (chunks.length > MAX_DOC_CHUNKS) {
      throw new Error('This file is too large for the cloud archive. Please choose a smaller file (under ~2 MB).');
    }
  }

  const payload: Record<string, unknown> = {
    id: cleanId,
    title: cleanString(title, 180) || 'Untitled Document',
    eventType: cleanString(eventType, 80) || 'Document',
    dateLabel: cleanString(dateLabel, 80),
    notes: cleanString(notes, 1500),
    linkedPersonIds: cleanLinks,
    externalUrl: cleanString(externalUrl, 1200),
    thumbnailDataUrl: cleanString(thumbnailDataUrl, 90000),
    mimeType: cleanString(mimeType, 80) || 'image/jpeg',
    fileName: cleanString(fileName, 180),
    chunkCount: chunks.length,
    uploadedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    uploadedBy: uid,
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'documents', cleanId), payload);
    chunks.forEach((data, index) => {
      batch.set(doc(db, 'documents', cleanId, 'chunks', `chunk_${index}`), {
        docId: cleanId,
        index,
        data,
      });
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `documents/${cleanId}`);
  }

  if (safeFullData) {
    fullDocDataCache.set(cleanId, safeFullData);
  }

  return {
    id: cleanId,
    title: payload.title as string,
    eventType: payload.eventType as string,
    dateLabel: payload.dateLabel as string,
    notes: payload.notes as string,
    linkedPersonIds: cleanLinks,
    externalUrl: payload.externalUrl as string,
    thumbnailDataUrl: payload.thumbnailDataUrl as string,
    mimeType: payload.mimeType as string,
    fileName: payload.fileName as string,
    chunkCount: chunks.length,
    uploadedBy: uid,
  };
}

export async function updateArchiveDocumentMeta(
  docItem: ArchiveDocument,
  updates: { title: string; eventType: string; dateLabel: string; notes: string; linkedPersonIds: string[] },
  uid: string
): Promise<ArchiveDocument> {
  const cleanLinks = [...new Set(updates.linkedPersonIds.filter((x) => typeof x === 'string' && x.length > 0))].slice(0, 10);
  if (cleanLinks.length === 0) {
    throw new Error('Link this document to at least one person.');
  }
  const nextTitle = cleanString(updates.title, 180) || docItem.title;
  const nextEventType = cleanString(updates.eventType, 80) || docItem.eventType;
  const nextDateLabel = cleanString(updates.dateLabel, 80);
  const nextNotes = cleanString(updates.notes, 1500);

  try {
    await updateDoc(doc(db, 'documents', docItem.id), {
      title: nextTitle,
      eventType: nextEventType,
      dateLabel: nextDateLabel,
      notes: nextNotes,
      linkedPersonIds: cleanLinks,
      updatedAt: serverTimestamp(),
      uploadedBy: uid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `documents/${docItem.id}`);
  }

  return {
    ...docItem,
    title: nextTitle,
    eventType: nextEventType,
    dateLabel: nextDateLabel,
    notes: nextNotes,
    linkedPersonIds: cleanLinks,
    uploadedBy: uid,
  };
}

export async function deleteArchiveDocument(docMeta: ArchiveDocument): Promise<void> {
  try {
    const batch = writeBatch(db);
    const snap = await getDocs(query(collection(db, 'documents', docMeta.id, 'chunks'), limit(MAX_DOC_CHUNKS)));
    snap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'documents', docMeta.id));
    await batch.commit();
    fullDocDataCache.delete(docMeta.id);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `documents/${docMeta.id}`);
  }
}
