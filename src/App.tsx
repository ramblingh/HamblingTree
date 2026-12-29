import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  BarChart3,
  Clock,
  Download,
  FileText,
  GitFork,
  Loader2,
  LogIn,
  LogOut,
  Moon,
  Search,
  Shield,
  Sun,
  Trees,
  UserPlus,
  X,
} from 'lucide-react';
import {
  auth,
  resolveArchiveAccount,
  signInWithUsername,
  signOutUser,
  testConnection,
} from './lib/firebase';
import {
  deletePersonRecord,
  fetchAllDocuments,
  fetchAllFamilies,
  fetchAllPeople,
  fetchArchiveState,
  importAndLockArchive,
  saveFamily,
  savePerson,
  unlockAndResetArchive,
} from './lib/archiveService';
import { buildSurnameColorMap, getSurnameHex } from './lib/surnameColors';
import {
  exportToGedcom,
  parseGedcomDate,
  triggerGedcomDownload,
  type GedcomParseResult,
} from './lib/gedcom';
import {
  cleanAndFormatArchiveRecords,
  findDefaultFocusPersonId,
  hasValidFirstName,
  normalizePersonName,
} from './lib/nameFormat';
import type {
  AppTab,
  ArchiveDocument,
  ArchiveRole,
  ArchiveState,
  Family,
  Person,
  TreeStyle,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FirstTimeSetupGate } from './components/setup/FirstTimeSetupGate';
import { TreeWorkspace } from './components/tree/TreeWorkspace';
import { TimelineView } from './components/timeline/TimelineView';
import { AnalyticsView } from './components/analytics/AnalyticsView';
import { KinshipView } from './components/kinship/KinshipView';
import { DocumentsView } from './components/documents/DocumentsView';
import { PersonPopupModal, type RelativeInput } from './components/person/PersonPopupModal';
import { AddPersonModal, type NewPersonPayload } from './components/person/AddPersonModal';
import { OwnerAdminModal } from './components/admin/OwnerAdminModal';
import { LoginModal } from './components/auth/LoginModal';

const NAV_TABS: { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'tree', label: 'Tree', icon: Trees },
  { id: 'timeline', label: 'Timeline', icon: Clock },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'kinship', label: 'Kinship', icon: GitFork },
];

function getInitialTab(): AppTab {
  const hash = window.location.hash.replace('#/', '').toLowerCase();
  if (hash === 'timeline' || hash === 'analytics' || hash === 'kinship' || hash === 'documents') {
    return hash;
  }
  return 'tree';
}

function ArchiveApp() {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<ArchiveRole>('viewer');
  const [displayName, setDisplayName] = useState('Visitor');

  const [loadingArchive, setLoadingArchive] = useState(true);
  const [archiveState, setArchiveState] = useState<ArchiveState | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [families, setFamilies] = useState<Family[]>([]);
  const [documents, setDocuments] = useState<ArchiveDocument[]>([]);

  const [activeTab, setActiveTab] = useState<AppTab>(getInitialTab);
  const [treeStyle, setTreeStyle] = useState<TreeStyle>('classic');
  const [focusPersonId, setFocusPersonId] = useState('');
  const [kinshipTarget, setKinshipTarget] = useState<{ id: string; ts: number } | null>(null);
  const [popupHistory, setPopupHistory] = useState<string[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [showAddPersonModal, setShowAddPersonModal] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [isDark, setIsDark] = useState<boolean>(() =>
    document.documentElement.classList.contains('dark')
  );

  // Both 'admin' (owner) and 'Hambling' (editor) can edit all data and add new people anywhere
  const canEdit = role === 'owner' || role === 'editor';
  const currentPopupPersonId = popupHistory.length > 0 ? popupHistory[popupHistory.length - 1] : null;

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  };

  const toggleTheme = () => {
    setIsDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      try {
        localStorage.setItem('heirloom-theme', next ? 'dark' : 'light');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const switchTab = (tab: AppTab) => {
    setActiveTab(tab);
    setMobileSearchOpen(false);
    window.location.hash = `#/${tab}`;
  };

  useEffect(() => {
    const onHash = () => setActiveTab(getInitialTab());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    void testConnection();
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setUser(fbUser);
      if (fbUser) {
        const resolved = resolveArchiveAccount(fbUser.email);
        setRole(resolved.role);
        setDisplayName(resolved.displayName);
      } else {
        setRole('viewer');
        setDisplayName('Visitor');
      }
    });
    return unsub;
  }, []);

  const reloadArchiveData = async () => {
    setLoadingArchive(true);
    try {
      const state = await fetchArchiveState();
      setArchiveState(state);
      if (state?.initialized) {
        const [ppl, fams, docs] = await Promise.all([
          fetchAllPeople(),
          fetchAllFamilies(),
          fetchAllDocuments().catch(() => [] as ArchiveDocument[]),
        ]);
        const cleaned = cleanAndFormatArchiveRecords(ppl, fams, state.rootPersonId);
        setPeople(cleaned.people);
        setFamilies(cleaned.families);
        setDocuments(docs);
        setFocusPersonId((prev) => {
          if (prev && cleaned.people.some((p) => p.id === prev)) return prev;
          return findDefaultFocusPersonId(cleaned.people, state.rootPersonId);
        });
      } else {
        setPeople([]);
        setFamilies([]);
        setDocuments([]);
      }
    } catch {
      showToast('Could not reach cloud archive.');
    } finally {
      setLoadingArchive(false);
    }
  };

  useEffect(() => {
    void reloadArchiveData();
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const surnameColorMap = useMemo(
    () => buildSurnameColorMap(people.map((p) => p.surname || '')),
    [people]
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return people
      .filter((p) => {
        const hay = [
          p.fullName,
          p.surname,
          p.givenName,
          p.birthPlace,
          p.deathPlace,
          p.occupation,
          p.birthYear ? String(p.birthYear) : '',
          p.deathYear ? String(p.deathYear) : '',
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 12);
  }, [searchQuery, people]);

  const openPersonPopup = (personId: string) => {
    setPopupHistory([personId]);
    setSearchOpen(false);
    setMobileSearchOpen(false);
  };

  const navigatePopupTo = (personId: string) => {
    setPopupHistory((prev) => [...prev, personId]);
  };

  const handleUsernameLogin = async (username: string, password: string) => {
    const res = await signInWithUsername(username, password);
    setUser(res.user);
    setRole(res.role);
    setDisplayName(res.displayName);
    showToast(`Signed in as ${res.displayName}.`);
  };

  const handleSignOut = async () => {
    await signOutUser();
    setRole('viewer');
    setDisplayName('Visitor');
    setMenuOpen(false);
    showToast('Signed out.');
  };

  const handleImportAndLock = async (parsed: GedcomParseResult, treeTitle: string) => {
    const activeUser = auth.currentUser || user;
    if (!activeUser || role !== 'owner') {
      throw new Error('Only the admin account can upload the GEDCOM file.');
    }
    const cleaned = cleanAndFormatArchiveRecords(parsed.people, parsed.families, parsed.rootPersonId);
    const rootPersonId = cleaned.people.some((p) => p.id === parsed.rootPersonId)
      ? parsed.rootPersonId
      : cleaned.people[0]?.id || '';
    await importAndLockArchive({
      people: cleaned.people,
      families: cleaned.families,
      treeTitle: treeTitle.trim() || 'The Hambling Family Archive',
      rootPersonId,
      ownerUid: activeUser.uid,
    });
    await reloadArchiveData();
    showToast('Archive published and initial upload locked.');
  };

  const handleSavePerson = async (updated: Person) => {
    if (!user) return;
    const norm = normalizePersonName(updated.givenName, updated.surname);
    const normalized: Person = {
      ...updated,
      givenName: norm.givenName,
      surname: norm.surname,
      fullName: norm.fullName || updated.fullName,
    };
    await savePerson(normalized, user.uid);
    setPeople((prev) => prev.map((p) => (p.id === normalized.id ? normalized : p)));
    showToast(`Saved ${normalized.fullName}.`);
  };

  const handleSaveFamily = async (updated: Family) => {
    if (!user) return;
    await saveFamily(updated, user.uid);
    setFamilies((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
    showToast('Wedding details updated.');
  };

  const handleDeletePerson = async (personId: string) => {
    await deletePersonRecord(personId);
    setPeople((prev) => prev.filter((p) => p.id !== personId));
    setPopupHistory([]);
    showToast('Profile removed.');
  };

  const createPersonWithLink = async (
    input: NewPersonPayload
  ) => {
    if (!user) return;
    if (!hasValidFirstName(input.givenName)) {
      throw new Error('Please enter a valid first name.');
    }
    if (!input.anchorPersonId) {
      throw new Error('Every person must be linked to an existing relative.');
    }
    const anchor = people.find((p) => p.id === input.anchorPersonId);
    if (!anchor) {
      throw new Error('Selected relative could not be found.');
    }

    const norm = normalizePersonName(input.givenName, input.surname);
    const fullName = norm.fullName;
    const bParsed = parseGedcomDate(input.birthDate);
    const dParsed = parseGedcomDate(input.deathDate);
    const mParsed = parseGedcomDate(input.marriageDate);
    const newId = `P_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;

    const newPerson: Person = {
      id: newId,
      givenName: norm.givenName,
      surname: norm.surname,
      fullName,
      sex: input.sex,
      birthDate: bParsed.display,
      ...(bParsed.year ? { birthYear: bParsed.year } : {}),
      ...(bParsed.month ? { birthMonth: bParsed.month } : {}),
      ...(bParsed.day ? { birthDay: bParsed.day } : {}),
      birthPlace: input.birthPlace,
      deathDate: dParsed.display,
      ...(dParsed.year ? { deathYear: dParsed.year } : {}),
      ...(dParsed.month ? { deathMonth: dParsed.month } : {}),
      ...(dParsed.day ? { deathDay: dParsed.day } : {}),
      deathPlace: input.deathPlace,
      burialPlace: '',
      occupation: input.occupation,
      biography: '',
      notes: '',
      avatarUrl: '',
      parentFamilyId: '',
      spouseFamilyIds: [],
      events: [],
      updatedBy: user.uid,
    };

    if (input.relationType === 'child') {
      const secondParent =
        input.secondParentId && input.secondParentId !== anchor.id
          ? people.find((p) => p.id === input.secondParentId)
          : undefined;

      if (secondParent) {
        // Look for an existing family union connecting both parents
        let fam = families.find(
          (f) =>
            (f.husbandId === anchor.id && f.wifeId === secondParent.id) ||
            (f.husbandId === secondParent.id && f.wifeId === anchor.id)
        );
        if (fam) {
          const updatedFam: Family = {
            ...fam,
            childIds: fam.childIds.includes(newId) ? fam.childIds : [...fam.childIds, newId],
          };
          newPerson.parentFamilyId = fam.id;
          await saveFamily(updatedFam, user.uid);
          await savePerson(newPerson, user.uid);
          setFamilies((prev) => prev.map((f) => (f.id === fam!.id ? updatedFam : f)));
          setPeople((prev) => [...prev, newPerson]);
        } else {
          const famId = `F_${Date.now()}`;
          let husbandId = anchor.id;
          let wifeId = secondParent.id;
          if (anchor.sex === 'F' && secondParent.sex !== 'F') {
            husbandId = secondParent.id;
            wifeId = anchor.id;
          }
          fam = {
            id: famId,
            husbandId,
            wifeId,
            childIds: [newId],
            marriageDate: '',
            marriagePlace: '',
            divorceDate: '',
            notes: '',
            updatedBy: user.uid,
          };
          const updatedAnchor: Person = {
            ...anchor,
            spouseFamilyIds: anchor.spouseFamilyIds.includes(famId)
              ? anchor.spouseFamilyIds
              : [...anchor.spouseFamilyIds, famId],
          };
          const updatedSecond: Person = {
            ...secondParent,
            spouseFamilyIds: secondParent.spouseFamilyIds.includes(famId)
              ? secondParent.spouseFamilyIds
              : [...secondParent.spouseFamilyIds, famId],
          };
          newPerson.parentFamilyId = famId;
          await saveFamily(fam, user.uid);
          await savePerson(updatedAnchor, user.uid);
          await savePerson(updatedSecond, user.uid);
          await savePerson(newPerson, user.uid);
          setFamilies((prev) => [...prev, fam!]);
          setPeople((prev) => [
            ...prev.map((p) => {
              if (p.id === anchor.id) return updatedAnchor;
              if (p.id === secondParent.id) return updatedSecond;
              return p;
            }),
            newPerson,
          ]);
        }
      } else {
        // Single parent selected: reuse an existing solo-parent family if any, else first spouse family, else create one
        let fam =
          families.find(
            (f) =>
              anchor.spouseFamilyIds.includes(f.id) &&
              ((f.husbandId === anchor.id && !f.wifeId) || (f.wifeId === anchor.id && !f.husbandId))
          ) || families.find((f) => anchor.spouseFamilyIds.includes(f.id));
        if (!fam) {
          const famId = `F_${Date.now()}`;
          fam = {
            id: famId,
            husbandId: anchor.sex === 'F' ? '' : anchor.id,
            wifeId: anchor.sex === 'F' ? anchor.id : '',
            childIds: [newId],
            marriageDate: '',
            marriagePlace: '',
            divorceDate: '',
            notes: '',
            updatedBy: user.uid,
          };
          const updatedAnchor = { ...anchor, spouseFamilyIds: [...anchor.spouseFamilyIds, famId] };
          newPerson.parentFamilyId = famId;
          await saveFamily(fam, user.uid);
          await savePerson(updatedAnchor, user.uid);
          await savePerson(newPerson, user.uid);
          setFamilies((prev) => [...prev, fam!]);
          setPeople((prev) => [...prev.map((p) => (p.id === anchor.id ? updatedAnchor : p)), newPerson]);
        } else {
          const updatedFam = {
            ...fam,
            childIds: fam.childIds.includes(newId) ? fam.childIds : [...fam.childIds, newId],
          };
          newPerson.parentFamilyId = fam.id;
          await saveFamily(updatedFam, user.uid);
          await savePerson(newPerson, user.uid);
          setFamilies((prev) => prev.map((f) => (f.id === fam!.id ? updatedFam : f)));
          setPeople((prev) => [...prev, newPerson]);
        }
      }
    } else if (input.relationType === 'spouse') {
      const famId = `F_${Date.now()}`;
      const newFam: Family = {
        id: famId,
        husbandId: anchor.sex === 'F' ? newId : anchor.id,
        wifeId: anchor.sex === 'F' ? anchor.id : newId,
        childIds: [],
        marriageDate: mParsed.display,
        ...(mParsed.year ? { marriageYear: mParsed.year } : {}),
        ...(mParsed.month ? { marriageMonth: mParsed.month } : {}),
        ...(mParsed.day ? { marriageDay: mParsed.day } : {}),
        marriagePlace: input.marriagePlace,
        divorceDate: '',
        notes: '',
        updatedBy: user.uid,
      };
      newPerson.spouseFamilyIds = [famId];
      const updatedAnchor = { ...anchor, spouseFamilyIds: [...anchor.spouseFamilyIds, famId] };
      await saveFamily(newFam, user.uid);
      await savePerson(newPerson, user.uid);
      await savePerson(updatedAnchor, user.uid);
      setFamilies((prev) => [...prev, newFam]);
      setPeople((prev) => [...prev.map((p) => (p.id === anchor.id ? updatedAnchor : p)), newPerson]);
    } else {
      // parent
      let famId = anchor.parentFamilyId;
      let fam = families.find((f) => f.id === famId);
      if (!fam) {
        famId = `F_${Date.now()}`;
        fam = {
          id: famId,
          husbandId: input.sex === 'F' ? '' : newId,
          wifeId: input.sex === 'F' ? newId : '',
          childIds: [anchor.id],
          marriageDate: '',
          marriagePlace: '',
          divorceDate: '',
          notes: '',
          updatedBy: user.uid,
        };
        newPerson.spouseFamilyIds = [famId];
        const updatedAnchor = { ...anchor, parentFamilyId: famId };
        await saveFamily(fam, user.uid);
        await savePerson(newPerson, user.uid);
        await savePerson(updatedAnchor, user.uid);
        setFamilies((prev) => [...prev, fam!]);
        setPeople((prev) => [...prev.map((p) => (p.id === anchor.id ? updatedAnchor : p)), newPerson]);
      } else {
        const updatedFam: Family = {
          ...fam,
          husbandId: !fam.husbandId && input.sex !== 'F' ? newId : fam.husbandId,
          wifeId: !fam.wifeId && input.sex === 'F' ? newId : fam.wifeId,
        };
        newPerson.spouseFamilyIds = [fam.id];
        await saveFamily(updatedFam, user.uid);
        await savePerson(newPerson, user.uid);
        setFamilies((prev) => prev.map((f) => (f.id === fam!.id ? updatedFam : f)));
        setPeople((prev) => [...prev, newPerson]);
      }
    }
    showToast(`Added ${fullName}.`);
  };

  const handleAddRelative = async (
    anchor: Person,
    relation: 'child' | 'spouse' | 'parent',
    input: RelativeInput
  ) => {
    await createPersonWithLink({
      givenName: input.givenName,
      surname: input.surname,
      sex: input.sex,
      birthDate: input.birthDate,
      birthPlace: input.birthPlace,
      deathDate: input.deathDate,
      deathPlace: '',
      occupation: '',
      relationType: relation,
      anchorPersonId: anchor.id,
      marriageDate: input.marriageDate,
      marriagePlace: input.marriagePlace,
    });
  };

  const handleExportGedcom = () => {
    const title = archiveState?.treeTitle || 'The Hambling Family Archive';
    const ged = exportToGedcom(people, families, title);
    const safeName = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-');
    triggerGedcomDownload(ged, `${safeName}.ged`);
    showToast('Exported updated .ged file.');
  };

  const handleRecoveryReset = async () => {
    await unlockAndResetArchive(people, families);
    setPeople([]);
    setFamilies([]);
    setPopupHistory([]);
    await reloadArchiveData();
    showToast('Archive unlocked for a fresh GEDCOM import.');
  };

  const isLockedArchive = Boolean(archiveState?.initialized && archiveState?.locked);

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F4EE] dark:bg-[#151311] text-[#1C1917] dark:text-[#F2ECE1] transition-colors">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-50 h-14 sm:h-16 px-3 sm:px-5 md:px-6 bg-[#FBF9F5]/95 dark:bg-[#191613]/95 backdrop-blur-sm border-b border-[#DDD5C6] dark:border-[#332E29] flex items-center justify-between gap-2 sm:gap-4">
        {/* Zone 1: Wordmark */}
        <button
          type="button"
          onClick={() => switchTab('tree')}
          className="font-serif text-lg sm:text-xl md:text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-[#F2ECE1] whitespace-nowrap truncate min-w-0 max-w-[185px] sm:max-w-[260px] cursor-pointer"
        >
          The Hambling Tree
        </button>

        {/* Zone 2: Desktop Navigation Tabs */}
        {isLockedArchive && (
          <nav className="hidden lg:flex items-center gap-7">
            {NAV_TABS.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => switchTab(t.id)}
                  className={`text-sm font-medium whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-[#1B4332] dark:border-[#52B788] text-[#1C1917] dark:text-[#F2ECE1]'
                      : 'border-transparent text-[#57534E] dark:text-[#ADA59A] hover:text-[#1C1917] dark:hover:text-[#F2ECE1]'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </nav>
        )}

        {/* Zone 3: Search, Dark Mode Toggle, Account Action */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {isLockedArchive && (
            <>
              {/* Desktop inline search */}
              <div ref={searchBoxRef} className="hidden sm:block relative">
                <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] w-[200px] md:w-[240px]">
                  <Search className="w-3.5 h-3.5 text-[#78716C] shrink-0" />
                  <input
                    type="text"
                    value={searchQuery}
                    onFocus={() => setSearchOpen(true)}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setSearchOpen(true);
                    }}
                    placeholder="Search ancestors…"
                    className="w-full bg-transparent text-xs text-[#1C1917] dark:text-[#F2ECE1] placeholder:text-[#8C847A] focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="text-[#78716C] hover:text-[#1C1917] dark:hover:text-[#F2ECE1] cursor-pointer"
                      aria-label="Clear search"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                {searchOpen && searchQuery.trim().length > 0 && (
                  <div className="absolute right-0 mt-2 w-80 max-h-80 overflow-y-auto rounded-xl border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] shadow-xl z-50 divide-y divide-[#E5DEC9] dark:divide-[#2D2823]">
                    {searchResults.length > 0 ? (
                      searchResults.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => openPersonPopup(p.id)}
                          className="w-full px-4 py-2.5 text-left hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] flex items-center gap-3 cursor-pointer"
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: getSurnameHex(p.surname, isDark, surnameColorMap) }}
                          />
                          <div className="min-w-0">
                            <p className="font-serif text-base font-semibold text-[#1C1917] dark:text-[#F2ECE1] truncate">
                              {p.fullName}
                            </p>
                            <p className="text-[11px] text-[#57534E] dark:text-[#ADA59A] truncate font-mono tabular-nums">
                              {p.birthYear || '?'}–{p.deathYear || ''} {p.birthPlace ? `· ${p.birthPlace.split(',')[0]}` : ''}
                            </p>
                          </div>
                        </button>
                      ))
                    ) : (
                      <p className="px-4 py-3 text-xs text-[#78716C] dark:text-[#8E867B]">
                        No ancestors match &ldquo;{searchQuery}&rdquo;.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Mobile search icon button */}
              <button
                type="button"
                onClick={() => setMobileSearchOpen((v) => !v)}
                className="sm:hidden w-9 h-9 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] flex items-center justify-center text-[#57534E] dark:text-[#ADA59A] cursor-pointer"
                aria-label="Search ancestors"
              >
                {mobileSearchOpen ? <X className="w-4 h-4" /> : <Search className="w-4 h-4" />}
              </button>
            </>
          )}

          {/* Dark Mode Toggle */}
          <button
            type="button"
            onClick={toggleTheme}
            className="w-9 h-9 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] flex items-center justify-center text-[#57534E] dark:text-[#D4A373] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] transition-colors cursor-pointer shrink-0"
            aria-label={isDark ? 'Switch to light parchment mode' : 'Switch to dark study mode'}
            title={isDark ? 'Light Parchment Mode' : 'Dark Study Mode'}
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Auth / Profile Menu */}
          {!user ? (
            <button
              type="button"
              onClick={() => setShowLoginModal(true)}
              className="flex items-center gap-1.5 px-3 h-9 rounded-lg text-xs font-medium bg-[#1B4332] dark:bg-[#52B788] text-white dark:text-[#151311] hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign In</span>
            </button>
          ) : (
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                className="flex items-center gap-2 pl-1.5 pr-2.5 h-9 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer whitespace-nowrap"
              >
                <span className="w-6 h-6 rounded-full bg-[#1B4332] text-white text-[11px] font-semibold flex items-center justify-center">
                  {displayName[0].toUpperCase()}
                </span>
                <span className="hidden sm:inline text-xs font-medium text-[#1C1917] dark:text-[#F2ECE1]">
                  {displayName}
                </span>
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-2 w-56 rounded-xl border border-[#DDD5C6] dark:border-[#332E29] bg-[#FBF9F5] dark:bg-[#1E1B18] shadow-xl py-1.5 z-50 text-sm">
                  <div className="px-4 py-2 border-b border-[#E5DEC9] dark:border-[#2D2823]">
                    <p className="font-medium text-xs text-[#1C1917] dark:text-[#F2ECE1] truncate">
                      {displayName}
                    </p>
                    <p className="text-[11px] text-[#78716C] dark:text-[#8E867B] capitalize">
                      {role === 'owner' ? 'Archive Owner' : role === 'editor' ? 'Archive Editor' : 'Viewer'}
                    </p>
                  </div>
                  {canEdit && isLockedArchive && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setShowAddPersonModal(true);
                      }}
                      className="w-full px-4 py-2.5 text-left text-xs flex items-center gap-2 hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      Add New Person
                    </button>
                  )}
                  {isLockedArchive && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        handleExportGedcom();
                      }}
                      className="w-full px-4 py-2.5 text-left text-xs flex items-center gap-2 hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export GEDCOM (.ged)
                    </button>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setShowAdminModal(true);
                      }}
                      className="w-full px-4 py-2.5 text-left text-xs flex items-center gap-2 hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer"
                    >
                      <Shield className="w-3.5 h-3.5" />
                      Archive Settings
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="w-full px-4 py-2.5 text-left text-xs flex items-center gap-2 text-[#9A3412] dark:text-[#E07A5F] hover:bg-[#EFEAE0] dark:hover:bg-[#2A2521] cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Expandable Mobile Search Drawer */}
      {isLockedArchive && mobileSearchOpen && (
        <div className="sm:hidden sticky top-14 z-40 px-3 py-2.5 bg-[#FBF9F5] dark:bg-[#191613] border-b border-[#DDD5C6] dark:border-[#332E29] shadow-md">
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg border border-[#DDD5C6] dark:border-[#332E29] bg-[#F7F4EE] dark:bg-[#151311]">
            <Search className="w-4 h-4 text-[#78716C] shrink-0" />
            <input
              autoFocus
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, place, or year…"
              className="w-full bg-transparent text-base text-[#1C1917] dark:text-[#F2ECE1] placeholder:text-[#8C847A] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-[#78716C] cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          {searchQuery.trim().length > 0 && (
            <div className="mt-2 max-h-64 overflow-y-auto rounded-lg border border-[#E5DEC9] dark:border-[#2D2823] divide-y divide-[#E5DEC9] dark:divide-[#2D2823] bg-[#F7F4EE] dark:bg-[#151311]">
              {searchResults.length > 0 ? (
                searchResults.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => openPersonPopup(p.id)}
                    className="w-full px-3.5 py-3 text-left flex items-center gap-3 active:bg-[#EFEAE0] dark:active:bg-[#2A2521]"
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: getSurnameHex(p.surname, isDark, surnameColorMap) }}
                    />
                    <div className="min-w-0">
                      <p className="font-serif text-base font-semibold truncate">{p.fullName}</p>
                      <p className="text-[11px] text-[#57534E] dark:text-[#ADA59A] font-mono tabular-nums truncate">
                        {p.birthYear || '?'}–{p.deathYear || ''} {p.birthPlace ? `· ${p.birthPlace.split(',')[0]}` : ''}
                      </p>
                    </div>
                  </button>
                ))
              ) : (
                <p className="px-3.5 py-3 text-xs text-[#78716C]">No matching ancestors.</p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 pb-16 lg:pb-0">
        {loadingArchive ? (
          <div className="min-h-[calc(100dvh-64px)] flex flex-col items-center justify-center gap-3 text-[#57534E] dark:text-[#ADA59A]">
            <Loader2 className="w-6 h-6 animate-spin" />
            <p className="font-serif text-lg">Opening Archive…</p>
          </div>
        ) : !isLockedArchive ? (
          <FirstTimeSetupGate
            role={role}
            onRequestSignIn={() => setShowLoginModal(true)}
            onImportAndLock={handleImportAndLock}
          />
        ) : (
          <>
            {activeTab === 'tree' && (
              <TreeWorkspace
                people={people}
                families={families}
                focusPersonId={focusPersonId}
                treeStyle={treeStyle}
                surnameColorMap={surnameColorMap}
                isDark={isDark}
                canEdit={canEdit}
                onChangeTreeStyle={setTreeStyle}
                onSelectPerson={openPersonPopup}
                onOpenAddPerson={() => setShowAddPersonModal(true)}
                onJumpToTimeline={() => switchTab('timeline')}
              />
            )}
            {activeTab === 'timeline' && (
              <TimelineView
                people={people}
                families={families}
                surnameColorMap={surnameColorMap}
                isDark={isDark}
                onSelectPerson={openPersonPopup}
              />
            )}
            {activeTab === 'analytics' && (
              <AnalyticsView
                people={people}
                families={families}
                surnameColorMap={surnameColorMap}
                isDark={isDark}
                onSelectPerson={openPersonPopup}
              />
            )}
            {activeTab === 'documents' && (
              <DocumentsView
                documents={documents}
                people={people}
                canEdit={canEdit}
                currentUid={user?.uid}
                onDocumentsChange={(next) => setDocuments(next)}
                onSelectPerson={openPersonPopup}
              />
            )}
            {activeTab === 'kinship' && (
              <KinshipView
                people={people}
                families={families}
                focusPersonId={focusPersonId}
                targetSelection={kinshipTarget}
                surnameColorMap={surnameColorMap}
                isDark={isDark}
                onSelectPerson={openPersonPopup}
              />
            )}
          </>
        )}
      </main>

      {/* Mobile Fixed Bottom Navigation Bar */}
      {isLockedArchive && (
        <nav
          aria-label="Primary mobile navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-[#FBF9F5]/95 dark:bg-[#191613]/95 backdrop-blur-sm border-t border-[#DDD5C6] dark:border-[#332E29] flex items-stretch justify-around pb-[env(safe-area-inset-bottom)]"
        >
          {NAV_TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => switchTab(t.id)}
                className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-2 min-h-[54px] text-[11px] font-medium cursor-pointer transition-colors ${
                  active
                    ? 'text-[#1B4332] dark:text-[#52B788]'
                    : 'text-[#78716C] dark:text-[#8E867B]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {/* Universal Person Popup Modal */}
      {currentPopupPersonId && (
        <PersonPopupModal
          personId={currentPopupPersonId}
          canGoBack={popupHistory.length > 1}
          people={people}
          families={families}
          documents={documents}
          surnameColorMap={surnameColorMap}
          isDark={isDark}
          canEdit={canEdit}
          onClose={() => setPopupHistory([])}
          onBack={() => setPopupHistory((prev) => prev.slice(0, -1))}
          onNavigatePerson={navigatePopupTo}
          onCenterTree={(id) => {
            setFocusPersonId(id);
            switchTab('tree');
          }}
          onCheckRelationship={(id) => {
            setKinshipTarget({ id, ts: Date.now() });
            switchTab('kinship');
          }}
          onSavePerson={handleSavePerson}
          onSaveFamily={handleSaveFamily}
          onDeletePerson={handleDeletePerson}
          onAddRelative={handleAddRelative}
        />
      )}

      {/* Add Person Modal (for admin and Hambling) */}
      {showAddPersonModal && canEdit && (
        <AddPersonModal
          people={people}
          families={families}
          defaultAnchorId={focusPersonId}
          onClose={() => setShowAddPersonModal(false)}
          onAdd={createPersonWithLink}
        />
      )}

      {/* Archive Settings Modal */}
      {showAdminModal && user && canEdit && (
        <OwnerAdminModal
          archiveState={archiveState}
          role={role}
          displayName={displayName}
          onClose={() => setShowAdminModal(false)}
          onExportGedcom={handleExportGedcom}
          onTitleUpdated={(nextTitle) =>
            setArchiveState((prev) => (prev ? { ...prev, treeTitle: nextTitle } : prev))
          }
          onRecoveryReset={handleRecoveryReset}
        />
      )}

      {/* Username / Password Sign-In Modal */}
      {showLoginModal && (
        <LoginModal
          onClose={() => setShowLoginModal(false)}
          onSubmit={handleUsernameLogin}
          subtitle={
            !isLockedArchive
              ? 'Sign in with the admin username and password to upload the GEDCOM file.'
              : 'Sign in with your username (admin or Hambling) and password to edit profiles and add relatives.'
          }
        />
      )}

      {/* Toast Feedback */}
      {toast && (
        <div className="fixed bottom-20 lg:bottom-5 left-1/2 -translate-x-1/2 z-[150] px-4 py-2.5 rounded-lg bg-[#1C1917] dark:bg-[#F2ECE1] text-[#F7F4EE] dark:text-[#151311] text-xs font-medium shadow-lg whitespace-nowrap max-w-[92vw] truncate">
          {toast}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ArchiveApp />
    </ErrorBoundary>
  );
}
