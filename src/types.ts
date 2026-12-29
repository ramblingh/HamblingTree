export type AppTab = 'tree' | 'timeline' | 'analytics' | 'kinship' | 'documents';

export type TreeStyle = 'classic' | 'lifelines';

export type PersonSex = 'M' | 'F' | 'X' | 'U';

export type AttachmentKind = 'photo' | 'document' | 'certificate' | 'letter' | 'census';

export type ArchiveRole = 'owner' | 'editor' | 'viewer';

export interface LifeEvent {
  id: string;
  type: string;
  date: string;
  year?: number;
  month?: number;
  day?: number;
  place: string;
  description: string;
}

export interface Person {
  id: string;
  gedcomId?: string;
  givenName: string;
  surname: string;
  fullName: string;
  sex: PersonSex;
  birthDate: string;
  birthYear?: number;
  birthMonth?: number;
  birthDay?: number;
  birthPlace: string;
  birthLat?: number;
  birthLng?: number;
  deathDate: string;
  deathYear?: number;
  deathMonth?: number;
  deathDay?: number;
  deathPlace: string;
  deathLat?: number;
  deathLng?: number;
  burialPlace: string;
  occupation: string;
  biography: string;
  notes: string;
  sources?: string;
  avatarUrl: string;
  parentFamilyId: string;
  spouseFamilyIds: string[];
  events: LifeEvent[];
  updatedAt?: unknown;
  updatedBy: string;
}

export interface Family {
  id: string;
  gedcomId?: string;
  husbandId: string;
  wifeId: string;
  childIds: string[];
  marriageDate: string;
  marriageYear?: number;
  marriageMonth?: number;
  marriageDay?: number;
  marriagePlace: string;
  marriageLat?: number;
  marriageLng?: number;
  divorceDate: string;
  notes: string;
  updatedAt?: unknown;
  updatedBy: string;
}

export interface Attachment {
  id: string;
  title: string;
  kind: AttachmentKind;
  dateLabel: string;
  caption: string;
  externalUrl: string;
  thumbnailDataUrl: string;
  uploadedAt?: unknown;
  uploadedBy: string;
}

export interface ArchiveDocument {
  id: string;
  title: string;
  eventType: string;
  dateLabel: string;
  notes: string;
  linkedPersonIds: string[];
  externalUrl: string;
  thumbnailDataUrl: string;
  mimeType: string;
  fileName: string;
  chunkCount: number;
  uploadedAt?: unknown;
  updatedAt?: unknown;
  uploadedBy: string;
}

export interface ArchiveState {
  initialized: boolean;
  locked: boolean;
  treeTitle: string;
  ownerUid: string;
  personCount: number;
  familyCount: number;
  rootPersonId: string;
  importedAt?: unknown;
  updatedAt?: unknown;
}

export interface KinshipStep {
  personId: string;
  edgeLabel: string;
}

export interface KinshipResult {
  personAId: string;
  personBId: string;
  label: string;
  description: string;
  degree?: number;
  removed?: number;
  commonAncestorIds: string[];
  steps: KinshipStep[];
}

export interface TimelineEntry {
  id: string;
  personId: string;
  personName: string;
  surname: string;
  type: 'birth' | 'marriage' | 'death' | 'event';
  title: string;
  dateLabel: string;
  year: number;
  month?: number;
  day?: number;
  place: string;
  detail: string;
}
