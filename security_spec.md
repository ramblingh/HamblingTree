# Security Specification — Heirloom Archive

## 1. Data Invariants
1. **Owner-Only GEDCOM Import & Reset:** Only the main `admin` account (`admin@heirloom-archive.app`) may create or update `archive/state` (upload/publish/reset the GEDCOM archive).
2. **Editor Access (`admin` and `Hambling`):** Both `admin` (`admin@heirloom-archive.app`) and `Hambling` (`hambling@heirloom-archive.app`) may create, edit, and delete records in `people`, `families`, `documents`, `documents/{docId}/chunks`, and legacy `people/{personId}/attachments`.
3. **Public Read-Only Archive:** `archive/state`, `people`, `families`, `documents`, `documents/{docId}/chunks`, and legacy `attachments` are publicly readable (zero email PII stored) so visitors on any device can explore the family tree and view linked documents without signing in.
4. **No Hardcoded Passwords:** Passwords are never embedded in client source code; sign-in uses Firebase Authentication Email/Password mapped internally from usernames (`admin` / `Hambling`).
5. **Size, Type & Temporal Integrity:** All IDs match `^[a-zA-Z0-9_\-]+$` (<= 128 chars), strings enforce explicit `.size()` bounds, arrays are strictly bounded (`spouseFamilyIds <= 20`, `events <= 40`, `childIds <= 40`, `linkedPersonIds` 1..10), document thumbnails <= 90000 chars, chunk payloads <= 450000 chars (0..6 chunks), and timestamps must equal `request.time`.

## 2. Adversarial Scenarios
1. Unauthenticated write to `people/I1` or `documents/doc1` -> `PERMISSION_DENIED`.
2. Non-authorized account writing to `people/I1` or `documents/doc1` -> `PERMISSION_DENIED`.
3. `Hambling` attempting to reset or overwrite `archive/state` -> `PERMISSION_DENIED`.
4. Shadow field injection (`isAdmin: true`) inside `people/I1` or `documents/doc1` -> `PERMISSION_DENIED`.
5. Oversized `thumbnailDataUrl` (> 90000 chars) or chunk `data` (> 450000 chars) -> `PERMISSION_DENIED`.
6. Empty `linkedPersonIds` array or > 10 linked IDs on `documents/doc1` -> `PERMISSION_DENIED`.
7. Client-spoofed `updatedAt` / `uploadedAt` timestamp -> `PERMISSION_DENIED`.
8. Client-spoofed `updatedBy` / `uploadedBy` UID -> `PERMISSION_DENIED`.
