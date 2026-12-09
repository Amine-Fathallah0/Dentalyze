# CI/CD Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the repo green (backend tests, frontend lint and build), package it as Docker images, and check every PR and push with GitHub Actions that publish images to GHCR.

**Architecture:** One entry workflow (`ci.yml`) detects which half of the repo changed and calls a reusable backend or frontend workflow; an always-running `CI summary` job is the single required check. Each reusable workflow tests first, then builds an image (pushed only on `push` events). `docker-compose.yml` runs the whole stack from those images.

**Tech Stack:** Django 5.2 / Daphne / Celery / PostgreSQL 16 / Redis 7, React 19 + Vite 7 + ESLint 9, Docker (python:3.12-slim-trixie, node:24-alpine, nginx:stable-alpine), GitHub Actions, GHCR.

**Spec:** `docs/ci-cd-design.md`

## Global Constraints

- **Commit every step.** Each step below ends with its own commit; never batch or squash them. The history is meant to show the progress.
- No `Co-Authored-By: Claude` trailer and no "Generated with Claude Code" line in commits or PR descriptions.
- Never commit `.env` files, secrets or model weights (`*.pt`); none of them go into a Docker image either.
- No blanket `eslint-disable`; every lint error gets a real code fix.
- Keep `eslint-plugin-react-hooks` at the locked 7.0.1 (do not run `npm update`; 7.1.1 adds false positives).
- Python 3.12 in CI and Docker. Node 24.
- Action versions: `actions/checkout@v7`, `actions/setup-python@v7`, `actions/setup-node@v7`, `docker/setup-buildx-action@v4`, `docker/login-action@v4`, `docker/metadata-action@v6`, `docker/build-push-action@v7`, `dorny/paths-filter@v4`.
- Image names: `ghcr.io/amine-fathallah0/dentalyze-backend`, `ghcr.io/amine-fathallah0/dentalyze-frontend`.
- Out of scope: live deployment, Dependabot, branch protection or repo settings, a configurable API URL.
- Ask the user before starting Docker Desktop, and before pushing the branch or opening a PR.
- Files are LF in git and CRLF on disk (`core.autocrlf=true`); match text, not line endings.

## Local test environment (used by the backend checks)

The backend checks need Python with `requirements-base.txt` installed, plus PostgreSQL and Redis running locally (`docker compose up -d redis` gives Redis). Settings need `SECRET_KEY` and `DB_*` in the environment. In Git Bash, from `pcdental/`:

```bash
set -a; . <(grep -E '^(DB_NAME|DB_USER|DB_PASSWORD|DB_HOST|DB_PORT)=' "C:/Users/Asus/Desktop/box/Pcd-project/pcdental/.env" | tr -d '\r'); set +a
export DEBUG=true SECRET_KEY="$(python -c 'import secrets; print(secrets.token_urlsafe(50))')"
```

Never print the `.env` values. `DEBUG=true` matters: otherwise `SECURE_SSL_REDIRECT` turns every test request into a 301.

---

### Task 1: Make the backend test suite run and pass

**Files:**
- Move: `pcdental/dentapp/tests.py` → `pcdental/dentapp/tests/test_auth.py`
- Modify: `pcdental/dentapp/tests/test_analysis_workflow.py`

- [ ] **Step 1.1: See the suite fail**

Run (from `pcdental/`, environment above): `python manage.py test dentapp --noinput`
Expected: an `ImportError` because the module `dentapp/tests.py` and the package `dentapp/tests/` clash, so nothing runs.

- [ ] **Step 1.2: Move the auth tests into the tests package**

```powershell
git mv pcdental/dentapp/tests.py pcdental/dentapp/tests/test_auth.py
```

In `pcdental/dentapp/tests/test_auth.py`, replace `from .models import Dentist, Patient` with `from dentapp.models import Dentist, Patient`.

Run: `python manage.py test dentapp --noinput`
Expected: the suite runs; 3 tests fail (`test_report_created_with_auto_generated_status`, `test_annotated_scan_created`, `test_openrouter_failure_creates_error_report`) because their mocks patch `infer_and_overlay`, which the task no longer calls.

```powershell
git add -A pcdental/dentapp
git commit -m "Move auth tests into the tests package so the suite runs"
```

- [ ] **Step 1.3: Point the YOLO mocks at `infer_and_overlay_with_mask`**

`dentapp/tasks/analysis.py` calls `yolo.infer_and_overlay_with_mask(image)`, which returns `(detections, overlay_png, mask_png, label_map)`. In `pcdental/dentapp/tests/test_analysis_workflow.py`:

Insert before `SAMPLE_REPORT_TEXT = (`:

```python
# What YOLOInferenceService.infer_and_overlay_with_mask returns:
# (detections, overlay_png, mask_png, {instance_id: class_name}).
SAMPLE_INFERENCE = (
    SAMPLE_DETECTIONS,
    _make_png_bytes(),
    _make_png_bytes(),
    {'1': 'tooth_decay', '2': 'wisdom_tooth'},
)

```

Replace all 3 occurrences of

```python
@patch('dentapp.tasks.analysis.YOLOInferenceService.infer_and_overlay', return_value=(SAMPLE_DETECTIONS, _make_png_bytes()))
```

with

```python
@patch('dentapp.tasks.analysis.YOLOInferenceService.infer_and_overlay_with_mask', return_value=SAMPLE_INFERENCE)
```

and the one occurrence of

```python
@patch('dentapp.tasks.analysis.YOLOInferenceService.infer_and_overlay', side_effect=RuntimeError('GPU OOM'))
```

with

```python
@patch('dentapp.tasks.analysis.YOLOInferenceService.infer_and_overlay_with_mask', side_effect=RuntimeError('GPU OOM'))
```

(That last test passed only by accident before, through "weights not found".)

Run: `python manage.py test dentapp --noinput`
Expected: `Ran 21 tests` … `OK`.

```powershell
git add pcdental/dentapp/tests/test_analysis_workflow.py
git commit -m "Fix stale YOLO mocks to target infer_and_overlay_with_mask"
```

- [ ] **Step 1.4: Check the CI commands pass**

Run: `python manage.py check` → `System check identified no issues`; `python manage.py makemigrations --check --dry-run` → `No changes detected`. Nothing to commit.

Tasks 2 to 6 fix the frontend. Every edit below was applied to a copy of `front-end/` and checked: lint goes from 43 errors to 0 and the build passes after every task. Each edit's old text occurs exactly once in its file unless stated otherwise.

### Task 2: Make the frontend build pass

**Line endings:** files are LF in git and may be CRLF on disk; match text, not line endings. Some original lines have trailing spaces (shown as-is in the blocks below).

- [ ] **Step 2.1: Define `chartDataAvailable` in the dentist dashboard**

Before the change, `npm run build` fails with `TS2304: Cannot find name 'chartDataAvailable'`. Git history shows the flag was a hard-coded `false` removed by mistake; charting has no backend endpoint.

In `front-end/src/pages/DentistDashboard.tsx`, replace:

```ts
        const chartingPatient = chartingPatients.find(p => p.patient_user_id === selectedChartingPatient);
```

with:

```ts
        const chartingPatient = chartingPatients.find(p => p.patient_user_id === selectedChartingPatient);
        // Charting has no backend endpoint yet, so the chart always shows its "not available" card.
        const chartDataAvailable = false;
```

Check before committing, so every commit builds:

```powershell
cd front-end; npm run build
```

Expected: exit 0.

Commit:

```powershell
git add -A front-end/src/pages/DentistDashboard.tsx
git commit -m "Fix frontend build: define chartDataAvailable in dentist dashboard"
```

- [ ] **Check the task**

```powershell
cd front-end; npm run lint
```

Expected after this task: 43 errors, build exit 0. Then:

```powershell
cd front-end; npm run build
```

Expected: exit 0. If either fails, fix it before moving on and commit the fix separately.

### Task 3: Remove unused code (`no-unused-vars`)

**Line endings:** files are LF in git and may be CRLF on disk; match text, not line endings. Some original lines have trailing spaces (shown as-is in the blocks below).

- [ ] **Step 3.1: Remove unused imports and variables**

In `front-end/src/components/FullReportModal.tsx`, replace:

```ts
import { memo, type JSX } from 'react';
```

with:

```ts
import { memo } from 'react';
```

In `front-end/src/components/appointments/AppointmentList.tsx`, replace:

```ts
  formatTime,
  formatDate,
```

with:

```ts
  formatTime,
```

In `front-end/src/components/ui/Dropdown.tsx`, replace:

```ts
  memo,
  type ReactNode,
  type KeyboardEvent
```

with:

```ts
  memo,
  type KeyboardEvent
```

In `front-end/src/components/ui/Modal.tsx`, replace:

```ts
import { useEffect, useCallback, type ReactNode, type KeyboardEvent } from 'react';
```

with:

```ts
import { useEffect, useCallback, type ReactNode } from 'react';
```

In `front-end/src/data/database.ts`, replace:

```ts
import type {
  User,
  Finding,
  Case,
  Notification,
  AssignmentRequest,
  Appointment,
```

with:

```ts
import type {
  Finding,
  Case,
  Appointment,
```

In `front-end/src/hooks/useForm.ts`, replace:

```ts
            const { [name as keyof T]: _, ...rest } = prevErrors;
            return rest as Partial<Record<keyof T, string>>;
```

with:

```ts
            const rest = { ...prevErrors };
            delete rest[name as keyof T];
            return rest;
```

In `front-end/src/hooks/useLocalStorage.ts`, replace:

```ts
import { useState, useEffect, useCallback } from 'react';
```

with:

```ts
import { useState, useCallback } from 'react';
```

Check before committing, so every commit builds:

```powershell
cd front-end; npm run build
```

Expected: exit 0.

Commit:

```powershell
git add -A front-end/src/components front-end/src/data front-end/src/hooks
git commit -m "Remove unused imports and variables in frontend"
```

- [ ] **Step 3.2: Remove the unused `renderPatientsHub` view from the dentist dashboard**

`renderPatientsHub` is never called. Removing it leaves `inboxTabLabels`, `dashboardInboxExpanded`, `handleInboxIndicatorClick` and `setActiveInboxTab` unused, so they go too. Note for the user: the live inbox tab could already never change from 'new-uploads' before this change.

In `front-end/src/pages/DentistDashboard.tsx`, delete everything from the line that starts with

```ts
  const renderPatientsHub = () => (
```

up to, but not including, the line

```ts
  // Pending request handlers
```

In `front-end/src/pages/DentistDashboard.tsx`, delete:

```ts
const inboxTabLabels: Record<InboxTab, string> = {
  'new-uploads': 'New Uploads',
  'needs-review': 'Needs Review',
  finalized: 'Finalized / Sent',
};
```

In `front-end/src/pages/DentistDashboard.tsx`, delete:

```ts
  const [dashboardInboxExpanded, setDashboardInboxExpanded] = useState(false);
```

In `front-end/src/pages/DentistDashboard.tsx`, replace:

```ts
  const [activeInboxTab, setActiveInboxTab] = useState<InboxTab>('new-uploads');
```

with:

```ts
  // Nothing switches this tab any more: its only switcher was the unused renderPatientsHub view.
  const [activeInboxTab] = useState<InboxTab>('new-uploads');
```

In `front-end/src/pages/DentistDashboard.tsx`, delete:

```ts
  const handleInboxIndicatorClick = (tab: InboxTab) => {
    setActiveInboxTab(tab);
    setDashboardInboxExpanded(prev => (prev && activeInboxTab === tab ? false : true));
  };
```

Check before committing, so every commit builds:

```powershell
cd front-end; npm run build
```

Expected: exit 0.

Commit:

```powershell
git add -A front-end/src/pages/DentistDashboard.tsx
git commit -m "Remove unused renderPatientsHub view from dentist dashboard"
```

- [ ] **Step 3.3: Drop the unused high-priority treatment count from the patient dashboard**

In `front-end/src/pages/PatientDashboard.tsx`, delete:

```ts
  const { treatmentSuggestions } = database;
```

In `front-end/src/pages/PatientDashboard.tsx`, replace:

```ts
  const { totalVisits, highPriorityTreatments, lastVisitCase } = useMemo(() => ({
    totalVisits: patientCases.length,
    highPriorityTreatments: treatmentSuggestions.filter(t => t.priority === 'High').length,
```

with:

```ts
  const { totalVisits, lastVisitCase } = useMemo(() => ({
    totalVisits: patientCases.length,
```

In `front-end/src/pages/PatientDashboard.tsx`, replace:

```ts
  }), [patientCases, treatmentSuggestions]);
```

with:

```ts
  }), [patientCases]);
```

Check before committing, so every commit builds:

```powershell
cd front-end; npm run build
```

Expected: exit 0.

Commit:

```powershell
git add -A front-end/src/pages/PatientDashboard.tsx
git commit -m "Drop unused high-priority treatment count from patient dashboard"
```

- [ ] **Step 3.4: Delete the unused `useAsync` and `usePrevious` hooks**

Neither hook is imported anywhere (`grep -rn "useAsync\|usePrevious" front-end/src` shows only these definitions).

Delete the file `front-end/src/hooks/useAsync.ts` (`git rm front-end/src/hooks/useAsync.ts`).

In `front-end/src/hooks/useUtils.ts`, replace:

```ts
import { useState, useCallback, useEffect, useRef } from 'react';
```

with:

```ts
import { useState, useCallback, useEffect } from 'react';
```

In `front-end/src/hooks/useUtils.ts`, delete:

```ts
export function usePrevious<T>(value: T): T | undefined {
  const ref = useRef<T | undefined>(undefined);
  
  useEffect(() => {
    ref.current = value;
  }, [value]);
  
  return ref.current;
}
```

In `front-end/src/hooks/index.ts`, delete:

```ts
export { useAsync } from './useAsync';
```

In `front-end/src/hooks/index.ts`, replace:

```ts
export { useToggle, usePrevious, useMediaQuery, useKeyPress } from './useUtils';
```

with:

```ts
export { useToggle, useMediaQuery, useKeyPress } from './useUtils';
```

Check before committing, so every commit builds:

```powershell
cd front-end; npm run build
```

Expected: exit 0.

Commit:

```powershell
git add -A front-end/src/hooks
git commit -m "Delete unused useAsync and usePrevious hooks"
```

- [ ] **Step 3.5: Remove unused `TreatmentPlanning` props**

In `front-end/src/components/TreatmentPlanning.tsx`, replace:

```ts
interface TreatmentPlanningProps {
  userId: string;
  userName: string;
  userRole: 'patient' | 'dentist';
  patientId?: string;
  patientName?: string;
}
```

with:

```ts
interface TreatmentPlanningProps {
  userId: string;
  userRole: 'patient' | 'dentist';
}
```

In `front-end/src/components/TreatmentPlanning.tsx`, replace:

```ts
const TreatmentPlanning = ({ 
  userId, 
  userName, 
  userRole, 
  patientId, 
  patientName 
}: TreatmentPlanningProps) => {
```

with:

```ts
const TreatmentPlanning = ({ userId, userRole }: TreatmentPlanningProps) => {
```

In `front-end/src/pages/DentistDashboard.tsx`, replace:

```ts
          <TreatmentPlanning
            userId={currentDentistId}
            userName={currentDentistName}
            userRole="dentist"
```

with:

```ts
          <TreatmentPlanning
            userId={currentDentistId}
            userRole="dentist"
```

In `front-end/src/pages/PatientDashboard.tsx`, replace:

```ts
          <TreatmentPlanning
            userId={CURRENT_PATIENT_ID}
            userName={CURRENT_PATIENT_NAME}
            userRole="patient"
```

with:

```ts
          <TreatmentPlanning
            userId={CURRENT_PATIENT_ID}
            userRole="patient"
```

Check before committing, so every commit builds:

```powershell
cd front-end; npm run build
```

Expected: exit 0.

Commit:

```powershell
git add -A front-end/src/components/TreatmentPlanning.tsx front-end/src/pages
git commit -m "Remove unused TreatmentPlanning props"
```

- [ ] **Check the task**

```powershell
cd front-end; npm run lint
```

Expected after this task: 27 errors, no `@typescript-eslint/no-unused-vars` left, build exit 0. Then:

```powershell
cd front-end; npm run build
```

Expected: exit 0. If either fails, fix it before moving on and commit the fix separately.

### Task 4: Replace `any` with real types (`no-explicit-any`)

**Line endings:** files are LF in git and may be CRLF on disk; match text, not line endings. Some original lines have trailing spaces (shown as-is in the blocks below).

- [ ] **Step 4.1: Type the `TreatmentPlanning` badge variants**

Behaviour is unchanged: the shadcn `Badge` has no info/success/warning/danger variants, so those tones already rendered as a plain pill.

In `front-end/src/components/TreatmentPlanning.tsx`, replace:

```ts
import { 
  useState, 
  useCallback, 
  useMemo, 
  memo
} from 'react';
```

with:

```ts
import { 
  useState, 
  useCallback, 
  useMemo, 
  memo,
  type ComponentProps
} from 'react';
```

In `front-end/src/components/TreatmentPlanning.tsx`, replace:

```ts
  low: { variant: 'success', label: 'Low' },
} as const;
```

with:

```ts
  low: { variant: 'success', label: 'Low' },
} as const;

type Tone = 'default' | 'info' | 'success' | 'warning' | 'danger';
type BadgeVariant = ComponentProps<typeof Badge>['variant'];

// The shadcn Badge has no info/success/warning/danger variants, so those tones render as a
// plain pill (variant null). That is how they rendered before, behind an `as any` cast.
const TONE_TO_BADGE_VARIANT: Record<Tone, BadgeVariant> = {
  default: 'default',
  info: null,
  success: null,
  warning: null,
  danger: null,
};
```

In `front-end/src/components/TreatmentPlanning.tsx`, replace:

```ts
        <Badge variant={statusConfig.variant as any}>{statusConfig.label}</Badge>
```

with:

```ts
        <Badge variant={TONE_TO_BADGE_VARIANT[statusConfig.variant]}>{statusConfig.label}</Badge>
```

In `front-end/src/components/TreatmentPlanning.tsx`, replace:

```ts
    { variant: 'default', label: procedure.status };
```

with:

```ts
    { variant: 'default' as const, label: procedure.status };
```

In `front-end/src/components/TreatmentPlanning.tsx`, replace:

```ts
        <Badge variant={priorityConfig.variant as any}>
```

with:

```ts
        <Badge variant={TONE_TO_BADGE_VARIANT[priorityConfig.variant]}>
```

In `front-end/src/components/TreatmentPlanning.tsx`, replace:

```ts
        <Badge variant={statusConfig.variant as any}>
```

with:

```ts
        <Badge variant={TONE_TO_BADGE_VARIANT[statusConfig.variant]}>
```

In `front-end/src/components/TreatmentPlanning.tsx`, replace:

```ts
                  variant={STATUS_CONFIG[selectedPlan.status].variant as any} 
```

with:

```ts
                  variant={TONE_TO_BADGE_VARIANT[STATUS_CONFIG[selectedPlan.status].variant]} 
```

Check before committing, so every commit builds:

```powershell
cd front-end; npm run build
```

Expected: exit 0.

Commit:

```powershell
git add -A front-end/src/components/TreatmentPlanning.tsx
git commit -m "Type TreatmentPlanning badge variants instead of casting to any"
```

- [ ] **Step 4.2: Type API error handling in the auth pages**

In `front-end/src/lib/api.ts`, replace:

```ts
export default api;
```

with:

```ts
/** Error body returned by the Django REST API: a plain message, or `detail` and/or field errors. */
export type ApiErrorBody = string | { detail?: string; [field: string]: unknown };

export default api;
```

In `front-end/src/pages/Login.tsx`, replace:

```ts
import { toast } from 'sonner';
```

with:

```ts
import { isAxiosError } from 'axios';
import { toast } from 'sonner';
import type { ApiErrorBody } from '../lib/api';
```

In `front-end/src/pages/Login.tsx`, replace:

```ts
  const getErrorMessage = (error: any, fallback: string) => {
    const data = error?.response?.data;
    if (!data) return fallback;
    if (typeof data === 'string') return data;
    if (data.detail) return data.detail;
    if (data.username && Array.isArray(data.username)) return data.username.join(', ');
```

with:

```ts
  const getErrorMessage = (error: unknown, fallback: string) => {
    const data = isAxiosError<ApiErrorBody>(error) ? error.response?.data : undefined;
    if (!data) return fallback;
    if (typeof data === 'string') return data;
    if (data.detail) return data.detail;
    if (Array.isArray(data.username)) return data.username.join(', ');
```

In `front-end/src/pages/RegisterDentist.tsx`, replace:

```ts
import api from '../lib/api';
```

with:

```ts
import { isAxiosError } from 'axios';
import api, { type ApiErrorBody } from '../lib/api';
```

In `front-end/src/pages/RegisterDentist.tsx`, replace:

```ts
  const getErrorMessage = (error: any, fallback: string) => {
    const data = error.response?.data;
```

with:

```ts
  const getErrorMessage = (error: unknown, fallback: string) => {
    const data = isAxiosError<ApiErrorBody>(error) ? error.response?.data : undefined;
```

In `front-end/src/pages/RegisterDentist.tsx`, replace:

```ts
    } catch (error: any) {
```

with:

```ts
    } catch (error) {
```

In `front-end/src/pages/Signup.tsx`, replace:

```ts
import api from '../lib/api';
```

with:

```ts
import { isAxiosError } from 'axios';
import api, { type ApiErrorBody } from '../lib/api';
```

In `front-end/src/pages/Signup.tsx`, replace:

```ts
  const getErrorMessage = (error: any, fallback: string) => {
    let msg = fallback;
    if (error.response?.data) {
      if (typeof error.response.data === 'string') {
        msg = `Server Error: ${error.response.status}`;
      } else if (error.response.data.detail) {
        msg = error.response.data.detail;
      } else {
        const errors: string[] = [];
        for (const [key, value] of Object.entries(error.response.data)) {
          if (typeof value === 'object' && value !== null) {
            for (const [subKey, subValue] of Object.entries(value as object)) {
```

with:

```ts
  const getErrorMessage = (error: unknown, fallback: string) => {
    let msg = fallback;
    const response = isAxiosError<ApiErrorBody>(error) ? error.response : undefined;
    if (response?.data) {
      if (typeof response.data === 'string') {
        msg = `Server Error: ${response.status}`;
      } else if (response.data.detail) {
        msg = response.data.detail;
      } else {
        const errors: string[] = [];
        for (const [key, value] of Object.entries(response.data)) {
          if (typeof value === 'object' && value !== null) {
            for (const [subKey, subValue] of Object.entries(value)) {
```

In `front-end/src/pages/Signup.tsx`, replace (all 2 occurrences):

```ts
          } catch (loginError: any) {
```

with:

```ts
          } catch (loginError) {
```

In `front-end/src/pages/Signup.tsx`, replace:

```ts
    } catch (error: any) {
```

with:

```ts
    } catch (error) {
```

Check before committing, so every commit builds:

```powershell
cd front-end; npm run build
```

Expected: exit 0.

Commit:

```powershell
git add -A front-end/src/lib/api.ts front-end/src/pages
git commit -m "Type API error handling in auth pages with isAxiosError"
```

- [ ] **Check the task**

```powershell
cd front-end; npm run lint
```

Expected after this task: 16 errors, no `@typescript-eslint/no-explicit-any` left, build exit 0. Then:

```powershell
cd front-end; npm run build
```

Expected: exit 0. If either fails, fix it before moving on and commit the fix separately.

### Task 5: Split non-component exports out of component files

**Line endings:** files are LF in git and may be CRLF on disk; match text, not line endings. Some original lines have trailing spaces (shown as-is in the blocks below).

- [ ] **Step 5.1: Stop exporting the variant helpers from `badge` and `button`**

`badgeVariants` and `buttonVariants` are not imported anywhere outside their own files.

In `front-end/src/components/ui/badge.tsx`, replace:

```ts
export { Badge, badgeVariants }
```

with:

```ts
export { Badge }
```

In `front-end/src/components/ui/button.tsx`, replace:

```ts
export { Button, buttonVariants }
```

with:

```ts
export { Button }
```

In `front-end/src/components/ui/index.ts`, replace:

```ts
export { Badge, badgeVariants } from './badge';
```

with:

```ts
export { Badge } from './badge';
```

In `front-end/src/components/ui/index.ts`, replace:

```ts
export { Button, buttonVariants } from './button';
```

with:

```ts
export { Button } from './button';
```

Check before committing, so every commit builds:

```powershell
cd front-end; npm run build
```

Expected: exit 0.

Commit:

```powershell
git add -A front-end/src/components/ui
git commit -m "Stop exporting variant helpers from badge and button"
```

- [ ] **Step 5.2: Move the toast context and hook into `toastContext.ts`**

In `front-end/src/components/ui/index.ts`, replace:

```ts
export { ToastProvider, useToast } from './Toast';
```

with:

```ts
export { ToastProvider } from './Toast';
export { useToast } from './toastContext';
```

Create `front-end/src/components/ui/toastContext.ts` with this content (replace the whole file if it exists):

```ts
import { createContext, useContext } from 'react';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

interface ToastContextType {
  showToast: (type: ToastType, message: string, duration?: number) => void;
}

export const ToastContext = createContext<ToastContextType | null>(null);

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used within ToastProvider');
  return context;
};
```

In `front-end/src/components/ui/Toast.tsx`, replace:

```ts
import { useState, useEffect, useCallback, createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import './Toast.css';

type ToastType = 'success' | 'error' | 'warning' | 'info';
```

with:

```ts
import { useState, useEffect, useCallback, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import { ToastContext, type ToastType } from './toastContext';
import './Toast.css';
```

In `front-end/src/components/ui/Toast.tsx`, delete:

```ts
interface ToastContextType {
  showToast: (type: ToastType, message: string, duration?: number) => void;
}

const ToastContext = createContext<ToastContextType | null>(null);

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used within ToastProvider');
  return context;
};
```

Check before committing, so every commit builds:

```powershell
cd front-end; npm run build
```

Expected: exit 0.

Commit:

```powershell
git add -A front-end/src/components/ui
git commit -m "Move toast context and useToast into toastContext.ts"
```

- [ ] **Step 5.3: Move `useAuth` into its own module and document the empty catch**

In `front-end/src/context/AuthContext.tsx`, replace:

```ts
  } catch {}
```

with:

```ts
  } catch {
    // Storage unavailable or corrupt: treat the user as logged out.
  }
```

In `front-end/src/context/AuthContext.tsx`, replace:

```ts
  createContext,
  useContext,
```

with:

```ts
  createContext,
```

In `front-end/src/context/AuthContext.tsx`, delete:

```ts
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
```

Create `front-end/src/context/useAuth.ts` with this content (replace the whole file if it exists):

```ts
import { useContext } from 'react';
import AuthContext from './AuthContext';

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
```

In `front-end/src/context/index.ts`, replace:

```ts
export { AuthProvider, useAuth } from './AuthContext';
```

with:

```ts
export { AuthProvider } from './AuthContext';
export { useAuth } from './useAuth';
```

In `front-end/src/App.tsx`, replace:

```ts
import { useAuth } from './context/AuthContext';
```

with:

```ts
import { useAuth } from './context/useAuth';
```

In `front-end/src/components/layout/DashboardLayout.tsx`, replace:

```ts
import { useAuth } from '../../context/AuthContext';
```

with:

```ts
import { useAuth } from '../../context/useAuth';
```

In `front-end/src/pages/AdminDashboard.tsx`, replace:

```ts
import { useAuth } from '../context/AuthContext';
```

with:

```ts
import { useAuth } from '../context/useAuth';
```

In `front-end/src/pages/DentistDashboard.tsx`, replace:

```ts
import { useAuth } from '../context/AuthContext';
```

with:

```ts
import { useAuth } from '../context/useAuth';
```

In `front-end/src/pages/Login.tsx`, replace:

```ts
import { useAuth } from '../context/AuthContext';
```

with:

```ts
import { useAuth } from '../context/useAuth';
```

In `front-end/src/pages/PatientDashboard.tsx`, replace:

```ts
import { useAuth } from '../context/AuthContext';
```

with:

```ts
import { useAuth } from '../context/useAuth';
```

In `front-end/src/pages/Signup.tsx`, replace:

```ts
import { useAuth } from '../context/AuthContext';
```

with:

```ts
import { useAuth } from '../context/useAuth';
```

Check before committing, so every commit builds:

```powershell
cd front-end; npm run build
```

Expected: exit 0.

Commit:

```powershell
git add -A front-end/src
git commit -m "Move useAuth into its own module and document empty catch"
```

- [ ] **Check the task**

```powershell
cd front-end; npm run lint
```

Expected after this task: 11 errors, no `react-refresh/only-export-components` or `no-empty` left, build exit 0. Then:

```powershell
cd front-end; npm run build
```

Expected: exit 0. If either fails, fix it before moving on and commit the fix separately.

### Task 6: Fix the React hooks rules (`purity`, `refs`, `set-state-in-effect`)

**Line endings:** files are LF in git and may be CRLF on disk; match text, not line endings. Some original lines have trailing spaces (shown as-is in the blocks below).

- [ ] **Step 6.1: Use `useId` for the toggle id (`purity`)**

`Math.random()` during render gives a new id on every render.

In `front-end/src/components/ui/Toggle.tsx`, replace:

```ts
import { memo, forwardRef, type InputHTMLAttributes } from 'react';
```

with:

```ts
import { memo, forwardRef, useId, type InputHTMLAttributes } from 'react';
```

In `front-end/src/components/ui/Toggle.tsx`, replace:

```ts
  const toggleId = id || `toggle-${Math.random().toString(36).slice(2)}`;
```

with:

```ts
  const generatedId = useId();
  const toggleId = id || generatedId;
```

Check before committing, so every commit builds:

```powershell
cd front-end; npm run build
```

Expected: exit 0.

Commit:

```powershell
git add -A front-end/src/components/ui/Toggle.tsx
git commit -m "Use useId for generated toggle ids"
```

- [ ] **Step 6.2: Use `useEffectEvent` in `useChatSocket` (`refs`)**

In `front-end/src/hooks/useChatSocket.ts`, replace:

```ts
import { useEffect, useRef } from 'react';
```

with:

```ts
import { useEffect, useEffectEvent } from 'react';
```

In `front-end/src/hooks/useChatSocket.ts`, replace:

```ts
  const handlerRef = useRef(onEvent);
  handlerRef.current = onEvent;
```

with:

```ts
  const handleEvent = useEffectEvent(onEvent);
```

In `front-end/src/hooks/useChatSocket.ts`, replace:

```ts
          handlerRef.current(data);
```

with:

```ts
          handleEvent(data);
```

Check before committing, so every commit builds:

```powershell
cd front-end; npm run build
```

Expected: exit 0.

Commit:

```powershell
git add -A front-end/src/hooks/useChatSocket.ts
git commit -m "Use useEffectEvent for the chat socket handler"
```

- [ ] **Step 6.3: Render `TextType` with JSX instead of `createElement` (`refs`)**

In `front-end/src/components/ui/TextType.tsx`, delete:

```ts
  createElement,
```

In `front-end/src/components/ui/TextType.tsx`, replace:

```ts
  return createElement(
    Component,
    {
      ref: containerRef,
      className: `text-type ${className}`,
      ...props
    },
    <span className="text-type__content" style={{ color: getCurrentTextColor() || 'inherit' }}>
      {displayedText}
      {showCursor && (
        <span
          ref={cursorRef}
          style={cursorStyle}
          className={`text-type__cursor ${cursorClassName} ${shouldHideCursor ? 'text-type__cursor--hidden' : ''}`}
        >
          {cursorCharacter}
        </span>
      )}
    </span>
  );
```

with:

```ts
  return (
    <Component ref={containerRef} className={`text-type ${className}`} {...props}>
      <span className="text-type__content" style={{ color: getCurrentTextColor() || 'inherit' }}>
        {displayedText}
        {showCursor && (
          <span
            ref={cursorRef}
            style={cursorStyle}
            className={`text-type__cursor ${cursorClassName} ${shouldHideCursor ? 'text-type__cursor--hidden' : ''}`}
          >
            {cursorCharacter}
          </span>
        )}
      </span>
    </Component>
  );
```

Check before committing, so every commit builds:

```powershell
cd front-end; npm run build
```

Expected: exit 0.

Commit:

```powershell
git add -A front-end/src/components/ui/TextType.tsx
git commit -m "Render TextType with JSX so refs are passed normally"
```

- [ ] **Step 6.4: Remove the `mounted` effect from the toast provider**

This is a client-only Vite app, so `document.body` always exists when the provider renders.

In `front-end/src/components/ui/Toast.tsx`, replace:

```ts
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);
```

with:

```ts
  const [toasts, setToasts] = useState<Toast[]>([]);
```

In `front-end/src/components/ui/Toast.tsx`, replace:

```ts
      {mounted && createPortal(
```

with:

```ts
      {createPortal(
```

Check before committing, so every commit builds:

```powershell
cd front-end; npm run build
```

Expected: exit 0.

Commit:

```powershell
git add -A front-end/src/components/ui/Toast.tsx
git commit -m "Remove mounted state from toast provider"
```

- [ ] **Step 6.5: Switch the pending-requests tab during render**

In `front-end/src/components/appointments/PendingRequestsWidget.tsx`, replace:

```ts
import { useEffect, useMemo, useRef, useState } from 'react';
```

with:

```ts
import { useMemo, useState } from 'react';
```

In `front-end/src/components/appointments/PendingRequestsWidget.tsx`, replace:

```ts
  const prevNeedsResponseCount = useRef(needsResponse.length);
  useEffect(() => {
    if (needsResponse.length > prevNeedsResponseCount.current) {
      setActiveTab('needs-response');
    }
    prevNeedsResponseCount.current = needsResponse.length;
  }, [needsResponse.length]);
```

with:

```ts
  // Jump to the "needs response" tab when a new request arrives. This adjusts state during
  // render instead of in an effect, React's recommended pattern for reacting to a changed value.
  const [prevNeedsResponseCount, setPrevNeedsResponseCount] = useState(needsResponse.length);
  if (needsResponse.length !== prevNeedsResponseCount) {
    setPrevNeedsResponseCount(needsResponse.length);
    if (needsResponse.length > prevNeedsResponseCount) {
      setActiveTab('needs-response');
    }
  }
```

Check before committing, so every commit builds:

```powershell
cd front-end; npm run build
```

Expected: exit 0.

Commit:

```powershell
git add -A front-end/src/components/appointments/PendingRequestsWidget.tsx
git commit -m "Switch pending-requests tab during render instead of in an effect"
```

- [ ] **Step 6.6: Scroll the animated list from the key handler**

In `front-end/src/components/ui/AnimatedList.tsx`, replace:

```ts
  useCallback,
  useEffect,
  useRef,
```

with:

```ts
  useCallback,
  useRef,
```

In `front-end/src/components/ui/AnimatedList.tsx`, delete:

```ts
  const [keyboardNav, setKeyboardNav] = useState<boolean>(false);
```

In `front-end/src/components/ui/AnimatedList.tsx`, replace:

```ts
  const handleKeyDown = useCallback(
```

with:

```ts
  const scrollIndexIntoView = useCallback((index: number) => {
    const container = listRef.current;
    const selectedItem = container?.querySelector<HTMLElement>(`[data-index="${index}"]`);
    if (!container || !selectedItem) {
      return;
    }

    const extraMargin = 50;
    const containerScrollTop = container.scrollTop;
    const containerHeight = container.clientHeight;
    const itemTop = selectedItem.offsetTop;
    const itemBottom = itemTop + selectedItem.offsetHeight;

    if (itemTop < containerScrollTop + extraMargin) {
      container.scrollTo({ top: itemTop - extraMargin, behavior: 'smooth' });
    } else if (itemBottom > containerScrollTop + containerHeight - extraMargin) {
      container.scrollTo({
        top: itemBottom - containerHeight + extraMargin,
        behavior: 'smooth',
      });
    }
  }, []);

  const handleKeyDown = useCallback(
```

In `front-end/src/components/ui/AnimatedList.tsx`, replace:

```ts
        e.preventDefault();
        setKeyboardNav(true);
        setSelectedIndex((prev) => Math.min(prev + 1, items.length - 1));
```

with:

```ts
        e.preventDefault();
        const nextIndex = Math.min(selectedIndex + 1, items.length - 1);
        setSelectedIndex(nextIndex);
        scrollIndexIntoView(nextIndex);
```

In `front-end/src/components/ui/AnimatedList.tsx`, replace:

```ts
        e.preventDefault();
        setKeyboardNav(true);
        setSelectedIndex((prev) => Math.max(prev - 1, 0));
```

with:

```ts
        e.preventDefault();
        const nextIndex = Math.max(selectedIndex - 1, 0);
        setSelectedIndex(nextIndex);
        scrollIndexIntoView(nextIndex);
```

In `front-end/src/components/ui/AnimatedList.tsx`, replace:

```ts
    [enableArrowNavigation, items, onItemSelect, selectedIndex]
```

with:

```ts
    [enableArrowNavigation, items, onItemSelect, scrollIndexIntoView, selectedIndex]
```

In `front-end/src/components/ui/AnimatedList.tsx`, delete everything from the line that starts with

```ts
  useEffect(() => {
    if (!keyboardNav
```

up to, but not including, the line

```ts
  return (
    <div className={`rb-scroll-list-container
```

Check before committing, so every commit builds:

```powershell
cd front-end; npm run build
```

Expected: exit 0.

Commit:

```powershell
git add -A front-end/src/components/ui/AnimatedList.tsx
git commit -m "Scroll AnimatedList from the key handler instead of an effect"
```

- [ ] **Step 6.7: Rewrite `useAuthenticatedFileUrl` without synchronous effect state**

Behaviour note: the hook now reports `loading: true` on the first render, and clears the old (revoked) URL immediately when `src` changes.

Create `front-end/src/hooks/useAuthenticatedFileUrl.ts` with this content (replace the whole file if it exists):

```ts
import { useEffect, useState } from 'react';
import api from '../lib/api';

interface AuthenticatedFileUrlState {
  objectUrl: string | null;
  loading: boolean;
  error: boolean;
}

const IDLE: AuthenticatedFileUrlState = { objectUrl: null, loading: false, error: false };
const LOADING: AuthenticatedFileUrlState = { objectUrl: null, loading: true, error: false };

/**
 * Fetches a private file (e.g. a CT scan) through the authenticated axios
 * client and exposes it as a `blob:` object URL safe to drop into <img src>.
 *
 * Why this exists: a plain <img src="..."> request never carries the JWT
 * Authorization header, so it can't reach an authenticated endpoint. Fetching
 * with axios + responseType:'blob' lets the request interceptor attach the
 * token; the resulting blob is wrapped in a temporary object URL.
 */
export function useAuthenticatedFileUrl(src: string | null | undefined): AuthenticatedFileUrlState {
  const [state, setState] = useState<AuthenticatedFileUrlState>(src ? LOADING : IDLE);
  const [prevSrc, setPrevSrc] = useState(src);

  // Reset during render when src changes (React's pattern for adjusting state to a new prop),
  // so callers never see the previous file's URL, which the effect cleanup has revoked.
  if (src !== prevSrc) {
    setPrevSrc(src);
    setState(src ? LOADING : IDLE);
  }

  useEffect(() => {
    if (!src) return;

    let cancelled = false;
    let createdUrl: string | null = null;

    api
      .get<Blob>(src, { responseType: 'blob' })
      .then((response) => {
        if (cancelled) return;
        createdUrl = URL.createObjectURL(response.data);
        setState({ objectUrl: createdUrl, loading: false, error: false });
      })
      .catch(() => {
        if (cancelled) return;
        setState({ objectUrl: null, loading: false, error: true });
      });

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [src]);

  return state;
}
```

Check before committing, so every commit builds:

```powershell
cd front-end; npm run build
```

Expected: exit 0.

Commit:

```powershell
git add -A front-end/src/hooks/useAuthenticatedFileUrl.ts
git commit -m "Reset useAuthenticatedFileUrl state during render when src changes"
```

- [ ] **Step 6.8: Fix the patient dashboard loaders and derive the selected job**

Behaviour note: if the open job disappears from the poll, the view keeps the snapshot the patient clicked.

In `front-end/src/pages/PatientDashboard.tsx`, replace:

```ts
  const loadBackendJobs = useCallback(async () => {
    try {
      const jobs = await fetchJobs();
      setBackendJobs(jobs);
    } catch (error) {
      console.error('Unable to load patient backend jobs', error);
    }
  }, []);

  const loadAppointments = useCallback(async () => {
    const requestId = ++appointmentsRequestId.current;
    try {
      const items = await fetchAppointments();
      if (requestId !== appointmentsRequestId.current) {
        return;
      }
      setAppointmentDtos(items);
      setAppointments(items.map(mapAppointmentDtoToUi));
    } catch (error) {
      if (requestId !== appointmentsRequestId.current) {
        return;
      }
      console.error('Unable to load appointments', error);
    }
  }, []);
```

with:

```ts
  // These loaders use .then() rather than await on purpose: react-hooks/set-state-in-effect
  // can't tell that a setState after an await runs asynchronously, so it would flag every
  // effect that calls them.
  const loadBackendJobs = useCallback(
    () =>
      fetchJobs()
        .then((jobs) => setBackendJobs(jobs))
        .catch((error) => console.error('Unable to load patient backend jobs', error)),
    [],
  );

  const loadAppointments = useCallback(() => {
    const requestId = ++appointmentsRequestId.current;
    return fetchAppointments()
      .then((items) => {
        if (requestId !== appointmentsRequestId.current) {
          return;
        }
        setAppointmentDtos(items);
        setAppointments(items.map(mapAppointmentDtoToUi));
      })
      .catch((error) => {
        if (requestId !== appointmentsRequestId.current) {
          return;
        }
        console.error('Unable to load appointments', error);
      });
  }, []);
```

In `front-end/src/pages/PatientDashboard.tsx`, replace:

```ts
  // Keep selectedJob in sync when backendJobs refresh (so dentist updates flow in live).
  useEffect(() => {
    if (!selectedJob) return;
    const fresh = backendJobs.find((j) => j.job_id === selectedJob.job_id);
    if (fresh && fresh !== selectedJob) {
      setSelectedJob(fresh);
    }
  }, [backendJobs, selectedJob]);
```

with:

```ts
  // The open job, taken from the latest backendJobs poll when present so dentist updates show live.
  const currentSelectedJob = useMemo(
    () => (selectedJob ? backendJobs.find((j) => j.job_id === selectedJob.job_id) ?? selectedJob : null),
    [backendJobs, selectedJob],
  );
```

In `front-end/src/pages/PatientDashboard.tsx`, replace:

```ts
        if (!selectedJob) { setActiveView('patient-results'); return null; }
        return (
          <PatientCaseDetailView
            job={selectedJob}
```

with:

```ts
        if (!currentSelectedJob) { setActiveView('patient-results'); return null; }
        return (
          <PatientCaseDetailView
            job={currentSelectedJob}
```

Check before committing, so every commit builds:

```powershell
cd front-end; npm run build
```

Expected: exit 0.

Commit:

```powershell
git add -A front-end/src/pages/PatientDashboard.tsx
git commit -m "Derive selected job and use promise loaders in patient dashboard"
```

- [ ] **Check the task**

```powershell
cd front-end; npm run lint
```

Expected after this task: 0 errors (1 existing warning in NotificationCenter.tsx), build exit 0. Then:

```powershell
cd front-end; npm run build
```

Expected: exit 0. If either fails, fix it before moving on and commit the fix separately.

### Task 7: Backend Docker image

**Files:**
- Create: `requirements-base.txt`; Modify: `requirements.txt`
- Modify: `pcdental/mysite/settings.py` (before `ROOT_URLCONF`)
- Create: `pcdental/Dockerfile`, `.dockerignore`

**Interfaces:**
- Produces: `requirements-base.txt` (installed by CI in Task 10), image built with `docker build -f pcdental/Dockerfile .` whose default command migrates then runs Daphne on port 8000 (used by Task 9).

- [ ] **Step 7.1: Split the requirements**

Create `requirements-base.txt`: the first two lines below, then every line of the current `requirements.txt` except `ultralytics==8.3.44`, in the same order:

```text
# Everything except the YOLO/PyTorch stack. CI installs only this file (the tests mock YOLO).
# For a full install, use requirements.txt.
```

Replace the whole of `requirements.txt` with:

```text
# Full install: the web app plus the YOLO/PyTorch stack used by the Celery worker.
-r requirements-base.txt
ultralytics==8.3.44
```

Check: `grep -c ultralytics requirements-base.txt` prints `0`; `pip install -r requirements-base.txt --dry-run` resolves.

```powershell
git add requirements.txt requirements-base.txt
git commit -m "Split requirements so CI can install without the YOLO stack"
```

- [ ] **Step 7.2: Serve static files with WhiteNoise when DEBUG is off**

In `pcdental/mysite/settings.py`, insert directly before the line `ROOT_URLCONF = 'mysite.urls'`:

```python
# With DEBUG off (e.g. in Docker), serve the collected static files (Django admin CSS/JS).
# Left out in development so a missing STATIC_ROOT doesn't trigger WhiteNoise warnings.
if not DEBUG:
    MIDDLEWARE.insert(1, 'whitenoise.middleware.WhiteNoiseMiddleware')

```

Index 1 is directly after `SecurityMiddleware`, where WhiteNoise must sit. Check (from `pcdental/`, environment above):

```bash
DEBUG=false python manage.py collectstatic --noinput
DEBUG=false SECURE_SSL_REDIRECT=false ALLOWED_HOSTS=testserver python -c "import os, django; os.environ.setdefault('DJANGO_SETTINGS_MODULE','mysite.settings'); django.setup(); from django.test import Client; print(Client().get('/static/admin/css/base.css').status_code)"
rm -rf static
python manage.py test dentapp --noinput
```

Expected: `200`, then `Ran 21 tests` … `OK` with no "No directory at" warnings.

```powershell
git add pcdental/mysite/settings.py
git commit -m "Serve static files with WhiteNoise when DEBUG is off"
```

- [ ] **Step 7.3: Add the root `.dockerignore`**

```text
.git
.github
.claude
.agents
**/__pycache__
**/*.pyc
**/.env
**/node_modules
front-end
notebooks
docs
postman
.postman
Report Generation
pcd-venv
env
venv
pcdental/media
pcdental/logs
pcdental/static
pcdental/models
**/*.pt
```

```powershell
git add .dockerignore
git commit -m "Add .dockerignore to keep secrets, weights and media out of images"
```

- [ ] **Step 7.4: Add `pcdental/Dockerfile`**

```dockerfile
# Backend image, shared by Daphne (default command) and the Celery worker.
# Build from the repo root: docker build -f pcdental/Dockerfile .
FROM python:3.12-slim-trixie

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# OpenCV (pulled in by ultralytics) needs libGL and GLib at import time.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgl1 libglib2.0-0t64 \
    && rm -rf /var/lib/apt/lists/*

# CPU-only PyTorch first, so ultralytics doesn't pull the much larger CUDA build.
RUN pip install --index-url https://download.pytorch.org/whl/cpu torch==2.11.0 torchvision==0.26.0

COPY requirements-base.txt requirements.txt /tmp/requirements/
RUN pip install -r /tmp/requirements/requirements.txt

RUN useradd --create-home --uid 1000 app
WORKDIR /app
COPY --chown=app:app pcdental/ ./
RUN mkdir -p media logs models static && chown app:app . media logs models static
USER app

# settings.py needs these to import; the values are placeholders used only by collectstatic.
RUN SECRET_KEY=collectstatic-placeholder DB_NAME=x DB_USER=x DB_PASSWORD=x DB_HOST=x DB_PORT=5432 \
    python manage.py collectstatic --noinput

EXPOSE 8000
CMD ["sh", "-c", "python manage.py migrate --noinput && exec daphne -b 0.0.0.0 -p 8000 mysite.asgi:application"]
```

Check (needs Docker Desktop running; ask the user first): `docker build -f pcdental/Dockerfile -t dentalyze-backend:dev .` succeeds, then `docker run --rm dentalyze-backend:dev python -c "import cv2, torch, ultralytics; print(torch.__version__)"` prints `2.11.0+cpu` and `docker run --rm dentalyze-backend:dev id -u` prints `1000`. If Docker is unavailable, note it and rely on the CI image job.

```powershell
git add pcdental/Dockerfile
git commit -m "Add backend Dockerfile with CPU-only PyTorch"
```

### Task 8: Frontend Docker image

**Files:** Create `front-end/Dockerfile`, `front-end/nginx.conf`, `front-end/.dockerignore`

- [ ] **Step 8.1: Add the nginx config and Dockerfile**

`front-end/nginx.conf`:

```nginx
server {
    listen 80;
    server_name _;
    root /usr/share/nginx/html;
    index index.html;

    # Vite puts hashed bundles in /assets/, so they can be cached forever.
    location /assets/ {
        add_header Cache-Control "public, max-age=31536000, immutable";
        try_files $uri =404;
    }

    # Send every other path to the SPA so React Router can handle it.
    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

`front-end/.dockerignore`:

```text
node_modules
dist
.env*
```

`front-end/Dockerfile`:

```dockerfile
# Build the Vite app, then serve the static files with nginx.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM nginx:stable-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
```

The lockfile already contains the `linux-x64-musl` binaries for rollup, Tailwind oxide and lightningcss, so `npm ci` works on Alpine.

Check (Docker running): `docker build -t dentalyze-frontend:dev front-end` succeeds; `docker run --rm -d -p 8080:80 --name fe-check dentalyze-frontend:dev`, then `curl -s -o /dev/null -w "%{http_code}" http://localhost:8080/login` prints `200`; `docker stop fe-check`.

```powershell
git add front-end/Dockerfile front-end/nginx.conf front-end/.dockerignore
git commit -m "Add frontend Dockerfile served by nginx with SPA fallback"
```

### Task 9: Run the whole stack with docker compose

**Files:** Modify `docker-compose.yml`; Create `pcdental/models/.gitkeep`

- [ ] **Step 9.1: Extend `docker-compose.yml`**

Replace the whole file with (keep the redis service exactly as it was; do **not** add a top-level `name:`, which would orphan the existing redis container):

```yaml
# Full stack: docker compose up --build (or docker compose pull && docker compose up).
# Needs pcdental/.env with SECRET_KEY and API_KEY, and the YOLO weights in pcdental/models/.
x-backend-environment: &backend-environment
  DB_HOST: postgres
  DB_PORT: "5432"
  DB_NAME: ${POSTGRES_DB:-dentalyze}
  DB_USER: ${POSTGRES_USER:-dentalyze}
  DB_PASSWORD: ${POSTGRES_PASSWORD:-dentalyze}
  REDIS_HOST: redis
  REDIS_PORT: "6379"
  CELERY_BROKER_URL: redis://redis:6379/0
  CELERY_RESULT_BACKEND: redis://redis:6379/0
  DEBUG: "false"
  ALLOWED_HOSTS: localhost,127.0.0.1
  CORS_ALLOWED_ORIGINS: http://localhost:5173
  # Plain HTTP on localhost, so the HTTPS-only settings are switched off.
  SECURE_SSL_REDIRECT: "false"
  SECURE_HSTS_SECONDS: "0"
  SESSION_COOKIE_SECURE: "false"
  CSRF_COOKIE_SECURE: "false"
  # Set explicitly: pcdental/.env may hold a path that only exists on the host.
  YOLO_MODEL_PATH: /app/models/yolov8m-seg.pt

x-backend-build: &backend-build
  context: .
  dockerfile: pcdental/Dockerfile

services:
  redis:
    image: redis:7-alpine
    ports:
      - "6379:6379"
    restart: unless-stopped

  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: ${POSTGRES_DB:-dentalyze}
      POSTGRES_USER: ${POSTGRES_USER:-dentalyze}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:-dentalyze}
    volumes:
      - postgres-data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $${POSTGRES_USER} -d $${POSTGRES_DB}"]
      interval: 5s
      timeout: 5s
      retries: 10
    restart: unless-stopped

  backend:
    image: ghcr.io/amine-fathallah0/dentalyze-backend:latest
    build: *backend-build
    env_file:
      - path: pcdental/.env
        required: false
    environment: *backend-environment
    ports:
      - "8000:8000"
    volumes:
      - media:/app/media
    depends_on:
      postgres:
        condition: service_healthy
      redis:
        condition: service_started
    restart: unless-stopped

  worker:
    image: ghcr.io/amine-fathallah0/dentalyze-backend:latest
    build: *backend-build
    command: ["celery", "-A", "mysite", "worker", "--loglevel=info", "--concurrency=1"]
    env_file:
      - path: pcdental/.env
        required: false
    environment: *backend-environment
    volumes:
      - media:/app/media
      - ./pcdental/models:/app/models:ro
    depends_on:
      postgres:
        condition: service_healthy
      redis:
        condition: service_started
    restart: unless-stopped

  frontend:
    image: ghcr.io/amine-fathallah0/dentalyze-frontend:latest
    build: front-end
    ports:
      - "5173:80"
    depends_on:
      - backend
    restart: unless-stopped

volumes:
  postgres-data:
  media:
```

Create the empty file `pcdental/models/.gitkeep` so the mounted folder exists after a clone (`*.pt` stays ignored). Check `git check-ignore -v pcdental/models/.gitkeep` prints nothing; if it is ignored, add `!pcdental/models/.gitkeep` to `.gitignore`.

Check: `docker compose config --quiet` exits 0.

```powershell
git add docker-compose.yml pcdental/models/.gitkeep
git commit -m "Run the full stack with docker compose"
```

- [ ] **Step 9.2: Smoke-test the stack (Docker running; ask first)**

```powershell
docker compose up --build -d
docker compose ps
```

Expected: all five services running; `curl -s -o /dev/null -w "%{http_code}" http://localhost:8000/admin/login/` → `200`; `http://localhost:8000/static/admin/css/base.css` → `200`; `http://localhost:5173/` → `200`; `docker compose logs worker` shows `celery@... ready`. Then `docker compose down` (keep volumes). Fix and commit any problem as its own commit.

### Task 10: GitHub Actions workflows

**Files:** Create `.github/workflows/backend.yml`, `.github/workflows/frontend.yml`, `.github/workflows/ci.yml`

Reusable workflows inherit the caller's event, so `github.event_name == 'push'` in them means a push to `main` or a tag. The caller jobs must grant `packages: write`, or the nested image jobs cannot request it.

- [ ] **Step 10.1: Backend workflow**

`.github/workflows/backend.yml`:

```yaml
name: Backend

on:
  workflow_call:
  workflow_dispatch:

permissions:
  contents: read

jobs:
  test:
    name: Backend tests
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:16-alpine
        env:
          POSTGRES_DB: dentalyze
          POSTGRES_USER: dentalyze
          POSTGRES_PASSWORD: dentalyze
        ports:
          - 5432:5432
        options: >-
          --health-cmd "pg_isready -U dentalyze"
          --health-interval 5s
          --health-timeout 5s
          --health-retries 10
      # Notifications send to the Redis channel layer, so tests need a real Redis.
      redis:
        image: redis:7-alpine
        ports:
          - 6379:6379
    env:
      DB_NAME: dentalyze
      DB_USER: dentalyze
      DB_PASSWORD: dentalyze
      DB_HOST: localhost
      DB_PORT: "5432"
      REDIS_HOST: localhost
      REDIS_PORT: "6379"
      # Without DEBUG, SECURE_SSL_REDIRECT turns every test request into a 301.
      DEBUG: "true"
    defaults:
      run:
        working-directory: pcdental
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-python@v7
        with:
          python-version: "3.12"
          cache: pip
          cache-dependency-path: requirements-base.txt
      - name: Install dependencies
        run: pip install -r ../requirements-base.txt
      - name: Generate a throwaway SECRET_KEY
        run: echo "SECRET_KEY=$(python -c 'import secrets; print(secrets.token_urlsafe(50))')" >> "$GITHUB_ENV"
      - name: Django system checks
        run: python manage.py check
      - name: Check for missing migrations
        run: python manage.py makemigrations --check --dry-run
      - name: Run tests
        run: python manage.py test dentapp --noinput

  image:
    name: Backend image
    needs: test
    runs-on: ubuntu-latest
    permissions:
      contents: read
      packages: write
    steps:
      - uses: actions/checkout@v7
      - uses: docker/setup-buildx-action@v4
      - name: Log in to GHCR
        if: github.event_name == 'push'
        uses: docker/login-action@v4
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - name: Set image name
        run: echo "IMAGE=ghcr.io/${GITHUB_REPOSITORY_OWNER,,}/dentalyze-backend" >> "$GITHUB_ENV"
      - name: Image tags
        id: meta
        uses: docker/metadata-action@v6
        with:
          images: ${{ env.IMAGE }}
          tags: |
            type=raw,value=latest,enable={{is_default_branch}}
            type=sha
            type=semver,pattern={{version}}
      - uses: docker/build-push-action@v7
        with:
          context: .
          file: pcdental/Dockerfile
          push: ${{ github.event_name == 'push' }}
          tags: ${{ steps.meta.outputs.tags }}
          labels: ${{ steps.meta.outputs.labels }}
          cache-from: type=gha,scope=backend
          cache-to: type=gha,mode=max,scope=backend
```

Check: `python -c "import yaml,sys; yaml.safe_load(open(sys.argv[1]))" .github/workflows/backend.yml` exits 0 (install PyYAML in the scratch venv if missing).

```powershell
git add .github/workflows/backend.yml
git commit -m "Add reusable backend workflow: tests and image build"
```

- [ ] **Step 10.2: Frontend workflow**

`.github/workflows/frontend.yml`:

```yaml
name: Frontend

on:
  workflow_call:
  workflow_dispatch:

permissions:
  contents: read

jobs:
  check:
    name: Frontend lint and build
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: front-end
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: "24"
          cache: npm
          cache-dependency-path: front-end/package-lock.json
      - run: npm ci
      - run: npm run lint
      - run: npm run build

  image:
    name: Frontend image
    needs: check
    runs-on: ubuntu-latest
    permissions:
      contents: read
      packages: write
    steps:
      - uses: actions/checkout@v7
      - uses: docker/setup-buildx-action@v4
      - name: Log in to GHCR
        if: github.event_name == 'push'
        uses: docker/login-action@v4
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - name: Set image name
        run: echo "IMAGE=ghcr.io/${GITHUB_REPOSITORY_OWNER,,}/dentalyze-frontend" >> "$GITHUB_ENV"
      - name: Image tags
        id: meta
        uses: docker/metadata-action@v6
        with:
          images: ${{ env.IMAGE }}
          tags: |
            type=raw,value=latest,enable={{is_default_branch}}
            type=sha
            type=semver,pattern={{version}}
      - uses: docker/build-push-action@v7
        with:
          context: front-end
          file: front-end/Dockerfile
          push: ${{ github.event_name == 'push' }}
          tags: ${{ steps.meta.outputs.tags }}
          labels: ${{ steps.meta.outputs.labels }}
          cache-from: type=gha,scope=frontend
          cache-to: type=gha,mode=max,scope=frontend
```

Check: the same YAML parse command on this file exits 0.

```powershell
git add .github/workflows/frontend.yml
git commit -m "Add reusable frontend workflow: lint, build and image"
```

- [ ] **Step 10.3: Entry workflow with change detection and summary check**

`.github/workflows/ci.yml`:

```yaml
name: CI

on:
  pull_request:
    branches: [main]
  push:
    branches: [main]
    tags: ["v*"]
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}

jobs:
  changes:
    name: Detect changes
    runs-on: ubuntu-latest
    permissions:
      contents: read
      pull-requests: read
    outputs:
      backend: ${{ steps.decide.outputs.backend }}
      frontend: ${{ steps.decide.outputs.frontend }}
    steps:
      - uses: actions/checkout@v7
      - name: Filter paths
        id: filter
        if: github.ref_type != 'tag' && github.event_name != 'workflow_dispatch'
        uses: dorny/paths-filter@v4
        with:
          filters: |
            backend:
              - 'pcdental/**'
              - 'requirements*.txt'
              - '.dockerignore'
              - '.github/workflows/backend.yml'
              - '.github/workflows/ci.yml'
            frontend:
              - 'front-end/**'
              - '.github/workflows/frontend.yml'
              - '.github/workflows/ci.yml'
      - name: Decide what to run
        id: decide
        env:
          RUN_ALL: ${{ github.ref_type == 'tag' || github.event_name == 'workflow_dispatch' }}
          BACKEND: ${{ steps.filter.outputs.backend }}
          FRONTEND: ${{ steps.filter.outputs.frontend }}
        run: |
          if [ "$RUN_ALL" = "true" ]; then BACKEND=true; FRONTEND=true; fi
          echo "backend=${BACKEND:-false}" >> "$GITHUB_OUTPUT"
          echo "frontend=${FRONTEND:-false}" >> "$GITHUB_OUTPUT"
          echo "backend=${BACKEND:-false} frontend=${FRONTEND:-false}"

  backend:
    name: Backend
    needs: changes
    if: needs.changes.outputs.backend == 'true'
    permissions:
      contents: read
      packages: write
    uses: ./.github/workflows/backend.yml

  frontend:
    name: Frontend
    needs: changes
    if: needs.changes.outputs.frontend == 'true'
    permissions:
      contents: read
      packages: write
    uses: ./.github/workflows/frontend.yml

  summary:
    name: CI summary
    if: always()
    needs: [changes, backend, frontend]
    runs-on: ubuntu-latest
    steps:
      - name: Show job results
        env:
          NEEDS: ${{ toJSON(needs) }}
        run: echo "$NEEDS"
      - name: Fail if a job failed or was cancelled
        if: contains(needs.*.result, 'failure') || contains(needs.*.result, 'cancelled')
        run: exit 1
```

Skipped jobs count as success, so a frontend-only PR does not wait for the backend. Check: YAML parse exits 0. If Docker is running, `docker run --rm -v "${PWD}:/repo" -w /repo rhysd/actionlint:latest` reports no errors.

```powershell
git add .github/workflows/ci.yml
git commit -m "Add CI entry workflow with path filtering and summary check"
```

### Task 11: README

**Files:** Modify `README.md`

- [ ] **Step 11.1: Add the CI badge**

Directly under the `# PCDent — AI-Powered Dental Assistance System` heading, add a blank line and:

```markdown
[![CI](https://github.com/Amine-Fathallah0/Dentalyze/actions/workflows/ci.yml/badge.svg)](https://github.com/Amine-Fathallah0/Dentalyze/actions/workflows/ci.yml)
```

```powershell
git add README.md
git commit -m "Add CI badge to README"
```

- [ ] **Step 11.2: Add a "Run with Docker" section**

Add `- [Run with Docker](#run-with-docker)` to the table of contents after `- [Running the Project](#running-the-project)`, and insert this section directly before `## Testing`:

````markdown
## Run with Docker

The whole stack (PostgreSQL, Redis, Django/Daphne, the Celery worker and the frontend) runs with Docker Compose.

1. Create `pcdental/.env` from `pcdental/.env.example` and set at least `SECRET_KEY` and `API_KEY`. Compose sets the database, Redis and HTTPS settings itself.
2. Put the YOLO weights at `pcdental/models/yolov8m-seg.pt`. They are mounted into the worker and never copied into an image.
3. Start everything:

```bash
docker compose up --build          # build the images locally
# or use the images published by CI:
docker compose pull && docker compose up
```

The frontend is on http://localhost:5173 and the API on http://localhost:8000. Data lives in the `postgres-data` and `media` volumes; `docker compose down -v` deletes them.
````

```powershell
git add README.md
git commit -m "Document running the stack with Docker"
```

- [ ] **Step 11.3: Update the Testing section and project tree**

Replace the body of `## Testing` with:

````markdown
Every pull request and push to `main` runs the CI workflow (`.github/workflows/ci.yml`): backend checks and tests, frontend lint and build, and Docker image builds. Only the parts that changed are checked; the `CI summary` job reports the overall result.

To run the same checks locally:

```bash
# Backend (needs PostgreSQL and Redis running, and SECRET_KEY / DB_* set)
cd pcdental
python manage.py check
python manage.py makemigrations --check --dry-run
python manage.py test dentapp

# Frontend
cd front-end
npm ci
npm run lint
npm run build
```

CI installs `requirements-base.txt`, which leaves out the YOLO/PyTorch stack; the tests mock the model.
````

In the project tree, change the `docker-compose.yml` comment from `# Redis service` to `# Full stack: Postgres, Redis, backend, worker, frontend`, add `├── requirements-base.txt` before `├── requirements.txt`, and add `├── .github/workflows/          # CI: ci.yml, backend.yml, frontend.yml` as the tree's first entry under `pcdent/`.

```powershell
git add README.md
git commit -m "Update README testing section for CI"
```

### Task 12: Verify on GitHub

- [ ] **Step 12.1: Final local check**

Backend: `python manage.py test dentapp --noinput` → 21 OK. Frontend: `npm run lint` → 0 errors; `npm run build` → exit 0. `git status` clean.

- [ ] **Step 12.2: Push and open a PR (ask the user first)**

Push the branch and open a PR to `main` with a summary of the steps above (no "Generated with Claude Code" line). Expected on the PR: `Detect changes`, `Backend / Backend tests`, `Backend / Backend image`, `Frontend / Frontend lint and build`, `Frontend / Frontend image` and `CI summary` all pass, and no image is pushed. Any fix goes in its own commit.

- [ ] **Step 12.3: Hand over the manual steps**

Tell the user: (1) in the repo's branch protection or ruleset for `main`, make `CI summary` the required check; (2) after the first merge to `main`, optionally make the `dentalyze-backend` and `dentalyze-frontend` packages public in their GHCR package settings. Do not change repository settings yourself.
