# PCDent — AI-Powered Dental Assistance System

[![CI](https://github.com/Amine-Fathallah0/Dentalyze/actions/workflows/ci.yml/badge.svg)](https://github.com/Amine-Fathallah0/Dentalyze/actions/workflows/ci.yml)

PCDent is a full-stack platform that helps dentists analyse **panoramic dental radiographs** and manage their clinical workflow. The web application is branded **Dentalyze**.

It combines a role-based clinic workflow app (patients, dentists, administrators) with an AI pipeline that detects and segments dental findings, drafts a structured radiograph report, and hands it to the dentist for review. The platform follows a **dentist-in-the-loop** approach: AI outputs are decision-support information, and the final interpretation and validation always stay with the dentist.

![Dentalyze landing page](docs/images/landing-page.jpg)

> Project ID **PCD/26/26**: Design and Development Project (PCD), National School of Computer Science (ENSI), University of Manouba, 2025/2026.

---

## Table of Contents

- [Screenshots](#screenshots)
- [Main Features](#main-features)
- [System Architecture](#system-architecture)
- [AI Component](#ai-component)
- [AI Workflow and Status Flows](#ai-workflow-and-status-flows)
- [Tech Stack](#tech-stack)
- [Repository Structure](#repository-structure)
- [Core Domain Models](#core-domain-models)
- [API Reference](#api-reference)
- [Local Development Setup](#local-development-setup)
- [Running the Project](#running-the-project)
- [Run with Docker](#run-with-docker)
- [Testing](#testing)
- [Security and Privacy Notes](#security-and-privacy-notes)
- [Notebooks](#notebooks)
- [Contributors](#contributors)
- [Disclaimer](#disclaimer)

---

## Screenshots

### Authentication

| Login | Registration |
|---|---|
| ![Login interface](docs/images/login.jpg) | ![Registration interface](docs/images/register.jpg) |

Users sign in with a username or email. New users pick a **patient** or **dentist** account at registration.

### AI-assisted report review

![AI-assisted report review page](docs/images/ai-report-review.jpg)

The dentist review page shows the panoramic radiograph with class-coloured segmentation overlays (which can be hidden) next to the AI draft report. The draft groups findings by region (upper jaw / lower jaw) and states each finding's confidence. The dentist edits the draft if needed, then confirms it.

### Real-time messaging

![Real-time messaging interface](docs/images/messaging.jpg)

Each linked dentist and patient share a conversation. Messages are stored in PostgreSQL and pushed live over WebSockets, with unread counts and read receipts.

---

## Main Features

### User management
- Dentist and patient registration, login and logout
- JWT authentication with refresh-token rotation and blacklisting
- Role-based access control (patient / dentist / administrator)
- Profile management

### Patient-dentist relationships
- Each dentist has a unique dentist code. A patient uses it to send a link request.
- Dentists approve or reject pending link requests.
- The active link controls access to appointments, scans, reports and conversations.

### Appointments and availability
- Patients request appointments, and dentists accept, decline or counter-propose a new time.
- Dentist-created appointments are confirmed immediately.
- Appointments can be cancelled, completed, or marked as no-show.
- Dentists set a weekly working schedule plus date-specific availability overrides.
- Bookable slots are computed from the schedule, the overrides and existing appointments.
- In-app notifications cover appointment requests, counter-proposals, acceptances, declines, cancellations and changes.

### Dental scan management
- Upload panoramic radiographs (`.jpg`, `.jpeg`, `.png` are analysed; `.dcm`, `.nii`, `.nrrd` are accepted for storage).
- Each scan is attached to a dentist-patient link.
- Files are served only through authenticated endpoints. `/media/` is not exposed publicly.
- An AI processing job is created automatically on upload.

> Some backend model and route names still use `CTScan` and `/ct-scans/` for compatibility. In the final project they represent uploaded panoramic dental scans.

### AI-assisted analysis and reporting
- YOLOv8m-seg inference on the uploaded radiograph, run as an asynchronous Celery task
- Detections with class labels, bounding boxes, confidence scores, instance masks and annotated overlays
- Report draft generated from the structured detections through an LLM (OpenRouter), with confidence tiers (low / medium / high) to avoid overclaiming
- Report sections: patient information, examination context, regional findings, summary, recommendations and an AI disclaimer
- The dentist edits and confirms the report. Confirmed reports can't be edited again.

### Treatment plans and tooth charts
- The dentist proposes a costed plan, the patient accepts it, and the dentist marks each procedure done
- Clinical chart per patient: missing teeth, implants, surface findings and notes, in FDI or Universal numbering

### Real-time messaging
- One conversation per dentist-patient link
- WebSocket push for new messages and read status (Django Channels + Redis channel layer)
- Unread tracking and persistent message history

### Administration
- Admin dashboard with platform statistics
- Dentist verification, rejection and suspension. Only verified dentists can take new patients; existing patients stay connected.
- Patient listing

---

## System Architecture

![Physical architecture](docs/images/physical-architecture.png)

The platform is organised into four logical layers:

| Layer | Responsibility |
|---|---|
| **Presentation** | Role-based React web interface for patients, dentists and administrators |
| **Application** | Django REST backend: authentication, profiles, links, appointments, scans, AI jobs, reports, messaging, permissions |
| **AI processing** | Celery worker running YOLOv8m-seg detection/segmentation, overlay and mask generation, and LLM report drafting |
| **Data** | PostgreSQL for relational data, local media storage for scans and AI outputs, Redis for the task queue and channel layer |

At runtime the browser talks to the Vite/React frontend, which calls the Django REST API over HTTP and opens a WebSocket for chat. Heavy AI work is pushed to a Celery worker through Redis, so the web app never blocks on inference.

---

## AI Component

The AI work follows two streams that are evaluated on the **same validation split, class list and COCO-style protocol**.

### Dataset and benchmark

The benchmark started from nearly **25,000 panoramic radiographs** from three sources:

| Source | Size | Notes |
|---|---|---|
| DENTEX (MICCAI 2023) | 1,005 images | Highest annotation quality, the benchmark's foundation |
| Dental X-Ray Panoramic Dataset (Roboflow) | ~13.8k images, 31 classes | Needed heavy cleaning: duplicates, low quality, inconsistent labels |
| DentalFull (Roboflow) | ~9.4k images, 12 classes | Unnamed numeric labels that had to be interpreted and harmonised |

A professional dentist helped validate images, review and correct annotations, and add anonymised clinical cases for under-represented classes. The data was converted to COCO format, cleaned and reduced to **10 classes**:

`Bone level resorption` · `Dental crown` · `Dental filling` · `Dental implant` · `Mandibular nerve` · `Maxillary sinus` · `Periodontal infection` · `Root canal treatment` · `Tooth decay` · `Wisdom tooth`

Dental impaction was merged into wisdom tooth. Orthodontic treatment, temporary tooth, absent tooth and unfavourable prognosis were dropped (too rare, ambiguous or not visually segmentable).

The validation split has **1,400 images and 13,468 annotated objects**. Images are resized to **672×672**, and masks to 168×168 for mask evaluation.

### Production stream: YOLOv8m-seg

YOLOv8m-seg is the model integrated into the platform. It produces boxes, instance masks, class labels and confidence scores, which become the overlays and structured findings the dentist reviews. It was chosen because it gave the strongest practical results in the final evaluation.

### Research stream: D-MODE

**D-MODE** (Dental Mask-aware Object Detection Engine) is the project's experimental transformer-based architecture:

- **DINOv2-Small** self-supervised backbone (early blocks frozen, blocks 8–11 fine-tuned)
- a **multi-scale bridge** that turns ViT tokens into spatial feature maps
- an **RT-DETR** query-based detector (no NMS)
- a **mask prediction head** for instance segmentation

Training used AdamW with separate backbone/head learning rates, gradient accumulation, mixed precision, class-aware sampling and class-weighted losses. D-MODE is documented at its evaluated checkpoint and isn't used in the deployed workflow.

### Results

Overall COCO-style performance on the shared validation split:

| Model | Output | AP | AP50 | AP75 | AR@100 |
|---|---|---|---|---|---|
| D-MODE | BBox | 0.309 | 0.562 | 0.306 | 0.443 |
| D-MODE | Mask | 0.118 | 0.347 | 0.041 | 0.173 |
| **YOLOv8m-seg** (production) | BBox | **0.434** | **0.681** | **0.446** | **0.541** |
| **YOLOv8m-seg** (production) | Mask | **0.285** | **0.610** | **0.222** | **0.386** |

![D-MODE vs YOLOv8m-seg performance](docs/images/model-comparison.png)

*In the chart, "Custom" refers to D-MODE.*

Per-class bbox AP50:

| Class | D-MODE | YOLOv8m-seg |
|---|---|---|
| Maxillary sinus | **0.922** | 0.859 |
| Mandibular nerve | **0.920** | 0.896 |
| Wisdom tooth | **0.920** | 0.907 |
| Dental implant | 0.959 | **0.980** |
| Dental crown | 0.866 | **0.883** |
| Dental filling | 0.635 | **0.756** |
| Root canal treatment | 0.153 | **0.476** |
| Tooth decay | 0.124 | **0.616** |
| Bone level resorption | **0.063** | 0.010 |
| Periodontal infection | 0.057 | **0.432** |

**Takeaways**
- YOLOv8m-seg is stronger overall and much better on clinically important pathology classes (tooth decay, periodontal infection, root canal treatment), so it is the production model.
- D-MODE is competitive on anatomical and object-like classes (maxillary sinus, mandibular nerve, wisdom tooth) but is under-confident. Its best F1 is 0.469 at a 0.05 threshold, against 0.760 for YOLOv8m-seg at 0.25. Its mask quality is also still limited.
- For context, top DENTEX systems report diagnosis AP around 30–40%, so panoramic dental detection stays a hard benchmark.

Planned D-MODE work: longer multi-GPU training, stronger mask supervision (Dice/Focal losses), confidence calibration (temperature scaling, label smoothing), and targeted augmentation for weak classes. Because the platform is decoupled, a new model can be swapped into the Celery worker without touching the UI or the API.

---

## AI Workflow and Status Flows

![AI job status workflow](docs/images/ai-job-workflow.png)

When a dentist uploads a scan:

1. A scan record and an `AIProcessingJob` are created, and a Celery task is queued.
2. The worker runs YOLOv8m-seg and saves the detections, the mask, the label map and an `AnnotatedScan` overlay.
3. The report service builds a draft from the detections (OpenRouter LLM) and stores it as a `DentalReport`.
4. The dentist reviews, edits and finalises the report.

### AI job status

```text
queued → segmentation_pending → draft_ready → dentist_reviewed → finalized
                     ↘ failed  (re-run with POST /jobs/<job_id>/generate-draft/)
```

`report_requested` also exists as a reserved intermediate state.

### Report status

```text
auto_generated → edited → confirmed        (confirmed reports are immutable)
error   = generation failed
deleted = soft-deleted
```

### Appointment status

```text
patient request  → pending_dentist ─┐
dentist counter  → pending_patient ─┼─ accept → confirmed → completed | no_show
                                    └─ decline / cancel → cancelled
dentist-created appointments start as confirmed
```

---

## Tech Stack

| Layer | Technologies |
|---|---|
| Frontend | React 19, TypeScript, Vite, React Router |
| UI / Styling | Tailwind CSS, HeroUI, Radix UI, Lucide React, Motion, GSAP |
| Backend | Django 5.2.1, Django REST Framework |
| Authentication | SimpleJWT (rotation + blacklist) |
| Realtime | Django Channels, channels-redis, Daphne (ASGI) |
| Async processing | Celery |
| Broker / channel layer | Redis (Docker Compose) |
| Database | PostgreSQL (psycopg3) |
| AI / Computer vision | Ultralytics YOLO, PyTorch, OpenCV, Transformers, TorchMetrics, pycocotools |
| Report generation | OpenRouter LLM API (NVIDIA Nemotron) |
| Tooling | Docker, Git, GitHub, VS Code, Postman, Kaggle notebooks |

---

## Repository Structure

```text
pcdent/
├── .github/workflows/             # CI: ci.yml, backend.yml, frontend.yml, smoke.yml
├── docs/
│   ├── images/                    # README screenshots and figures (from the final report)
│   └── ...                        # Design notes
├── front-end/                     # React + TypeScript frontend (Vite)
│   ├── src/
│   │   ├── components/            # Messaging, appointments, availability, case views, notifications
│   │   ├── pages/                 # Landing, login, signup, patient / dentist / admin dashboards
│   │   ├── hooks/                 # Incl. useChatSocket (WebSocket client)
│   │   ├── context/               # AuthContext
│   │   └── lib/                   # API clients and helpers
│   └── public/
├── notebooks/                     # AI evaluation notebooks (YOLOv8m-seg, D-MODE)
├── pcdental/                      # Django backend
│   ├── dentapp/                   # Main Django app
│   │   ├── migrations/
│   │   ├── services/              # yolo_service.py, report_service.py
│   │   ├── tasks/                 # Celery analysis task
│   │   ├── models.py
│   │   ├── serializers.py
│   │   ├── views.py
│   │   ├── urls.py
│   │   ├── consumers.py           # WebSocket chat consumer
│   │   ├── routing.py             # WebSocket routes
│   │   ├── ws_auth.py             # JWT auth for WebSockets
│   │   ├── scheduling.py          # Available-slot computation
│   │   ├── notifications.py       # Notification helpers
│   │   ├── dental_report_generator.py
│   │   └── signals.py
│   ├── mysite/                    # Project config (settings, urls, asgi, wsgi, celery)
│   ├── .env.example
│   └── manage.py
├── Report Generation/             # Standalone report-generator prototype
├── postman/                       # Postman collection
├── scripts/
│   └── smoke-test.sh              # Checks a running compose stack end to end
├── docker-compose.yml             # Full stack: Postgres, Redis, backend, worker, frontend
├── requirements-base.txt
├── requirements.txt
└── README.md
```

---

## Core Domain Models

| Model | Role |
|---|---|
| `User` | Custom user model (UUID primary key, unique email) |
| `Patient` / `Dentist` | Profiles linked one-to-one to a user. Dentists have a unique code and a verification status (pending, verified, rejected or suspended). |
| `DentistPatientLink` | Clinical relationship between a dentist and a patient |
| `Appointment` | Appointment on a link, with request / counter-proposal workflow and soft delete |
| `DentistSchedule` / `DentistAvailabilityOverride` | Weekly working hours and date-specific exceptions |
| `Notification` | In-app appointment notifications |
| `CTScan` | Uploaded dental scan file |
| `AIProcessingJob` | AI workflow status, annotated image, mask and label map for a scan |
| `AnnotatedScan` | Generated overlay image |
| `DentalReport` | AI-generated, edited and confirmed report with raw detections |
| `TreatmentPlan` / `TreatmentProcedure` | Costed plan on a link and its procedures. The status follows from what was accepted, done or cancelled. |
| `ToothRecord` | What a dentist charted on one tooth of one patient |
| `Conversation` / `Message` | Dentist-patient chat |

---

## API Reference

The backend root is `http://localhost:8000`. Only registration, login and token refresh are public. Everything else needs `Authorization: Bearer <access_token>`.

<details>
<summary><b>Authentication</b></summary>

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/dentists/register/` | Register a dentist |
| `POST` | `/patients/register/` | Register a patient |
| `POST` | `/login/` | Obtain access and refresh tokens |
| `POST` | `/token/refresh/` | Refresh the access token |
| `POST` | `/logout/` | Blacklist the refresh token |
| `GET` | `/me/` | Current user |

</details>

<details>
<summary><b>Patient-dentist links</b></summary>

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/links/` | List the current user's links |
| `GET` | `/links/active/` | List active links |
| `GET` | `/links/pending/` | List pending link requests |
| `POST` | `/links/request/` | Request a link with a dentist code |
| `POST` | `/links/<id>/approve/` | Approve a request (dentist) |
| `POST` | `/links/<id>/reject/` | Reject a request (dentist) |

</details>

<details>
<summary><b>Appointments, availability and notifications</b></summary>

| Method | Endpoint | Description |
|---|---|---|
| `GET` / `POST` | `/appointments/` | List / create appointments |
| `GET` / `PATCH` / `DELETE` | `/appointments/<id>/` | Retrieve / update / soft-delete |
| `GET` | `/appointments/type-suggestions/` | Appointment type suggestions |
| `POST` | `/appointments/<id>/counter-propose/` | Propose a different time |
| `POST` | `/appointments/<id>/accept/` | Accept a pending appointment |
| `POST` | `/appointments/<id>/decline/` | Decline a pending appointment |
| `POST` | `/appointments/<id>/cancel/` | Cancel |
| `POST` | `/appointments/<id>/complete/` | Mark completed |
| `POST` | `/appointments/<id>/mark-no-show/` | Mark no-show |
| `GET` / `PUT` | `/dentists/me/schedule/` | Dentist weekly schedule |
| `GET` / `POST` | `/dentists/me/overrides/` | Availability overrides |
| `GET` / `DELETE` | `/dentists/me/overrides/<id>/` | Retrieve / delete one override |
| `GET` | `/dentists/<dentist_id>/available-slots/` | Bookable slots |
| `GET` | `/notifications/` | List notifications |
| `POST` | `/notifications/<id>/read/` | Mark one as read |
| `POST` | `/notifications/read-all/` | Mark all as read |

</details>

<details>
<summary><b>Dental scans and AI jobs</b></summary>

| Method | Endpoint | Description |
|---|---|---|
| `GET` / `POST` | `/ct-scans/` | List / upload scans (multipart). Upload creates an AI job. |
| `GET` | `/ct-scans/<id>/file/` | Authenticated scan file |
| `GET` | `/jobs/` | List AI jobs |
| `GET` | `/jobs/<job_id>/` | Job details |
| `POST` | `/jobs/<job_id>/generate-draft/` | Re-run analysis and report generation |
| `GET` | `/jobs/<job_id>/annotated/` | Annotated overlay image |
| `GET` | `/jobs/<job_id>/mask/` | Segmentation mask |
| `POST` | `/jobs/<job_id>/review/` | Dentist review decision (`reviewed` / `finalized`) |
| `GET` | `/annotated-scans/` | List annotated scans |
| `GET` | `/annotated-scans/<id>/image/` | Annotated scan image |

</details>

<details>
<summary><b>Dental reports</b></summary>

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/dental-reports/` | List reports |
| `GET` | `/dental-reports/<id>/` | Retrieve a report |
| `PATCH` | `/dental-reports/<id>/edit/` | Edit report text |
| `POST` | `/dental-reports/<id>/confirm/` | Confirm (final, immutable) |
| `DELETE` | `/dental-reports/<id>/delete/` | Soft-delete |

</details>

<details>
<summary><b>Treatment plans and tooth charts</b></summary>

| Method | Endpoint | Description |
|---|---|---|
| `GET` / `POST` | `/treatment-plans/` | List your plans / propose one with its procedures (dentist) |
| `POST` | `/treatment-plans/<id>/accept/` | Accept a proposed plan (patient) |
| `POST` | `/treatment-plans/<id>/cancel/` | Cancel a plan that is not completed (dentist) |
| `POST` | `/treatment-plans/<id>/procedures/<procedure_id>/complete/` | Mark a procedure done, once the plan is accepted (dentist) |
| `GET` | `/links/<link_id>/chart/` | Every charted tooth of one patient (dentist) |
| `PUT` | `/links/<link_id>/chart/<tooth>/` | Save one tooth by FDI number. An empty record is removed. (dentist) |

</details>

<details>
<summary><b>Messaging</b></summary>

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/conversations/` | List conversations (last message, unread count) |
| `GET` / `POST` | `/conversations/<id>/messages/` | Fetch / send messages |
| `POST` | `/conversations/<id>/read/` | Mark as read |
| `WS` | `ws://localhost:8000/ws/chat/?token=<access_token>` | Real-time message and read-status events |

</details>

<details>
<summary><b>Platform admin</b> (staff users only)</summary>

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/platform-admin/stats/` | Platform statistics |
| `GET` | `/platform-admin/dentists/` | List dentists |
| `POST` | `/platform-admin/dentists/<dentist_id>/verify/` | Verify a dentist |
| `POST` | `/platform-admin/dentists/<dentist_id>/reject/` | Reject a dentist who is waiting for verification |
| `POST` | `/platform-admin/dentists/<dentist_id>/suspend/` | Suspend a verified dentist |
| `GET` | `/platform-admin/patients/` | List patients |

</details>

---

## Local Development Setup

### Prerequisites

- Python 3.11+
- Node.js 18+
- PostgreSQL
- Docker Desktop (for Redis)
- An OpenRouter API key (for report drafting)
- The YOLOv8m-seg weights file `yolov8m-seg.pt` (not committed, `*.pt` is git-ignored)

### 1. Clone the repository

```bash
git clone https://github.com/Amine-Fathallah0/pcdent.git
cd pcdent
```

### 2. Create a virtual environment and install backend dependencies

```bash
python -m venv env

# Windows
env\Scripts\activate
# Linux / macOS
source env/bin/activate

pip install -r requirements.txt
```

### 3. Configure environment variables

```bash
cp pcdental/.env.example pcdental/.env
```

Edit `pcdental/.env`. See [`pcdental/.env.example`](pcdental/.env.example) for every option.

```env
SECRET_KEY=your_django_secret_key
DEBUG=true

DB_NAME=your_database_name
DB_USER=your_database_user
DB_PASSWORD=your_database_password
DB_HOST=localhost
DB_PORT=5432

# Redis (Celery broker + Channels layer)
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
CELERY_BROKER_URL=redis://localhost:6379/0
CELERY_RESULT_BACKEND=redis://localhost:6379/0

# AI
API_KEY=your_openrouter_api_key
REPORT_GENERATION_TIMEOUT=30
CELERY_TASK_TIMEOUT=120
# Leave empty to use the default pcdental/models/yolov8m-seg.pt, or give an absolute path
YOLO_MODEL_PATH=
```

Never commit real secrets or API keys.

### 4. Add the YOLO weights

Put the weights at `pcdental/models/yolov8m-seg.pt`, or point `YOLO_MODEL_PATH` at an absolute path.

### 5. Run migrations and create an admin

```bash
cd pcdental
python manage.py migrate
python manage.py createsuperuser   # staff account: used for /admin/ and the admin dashboard
```

Visit times are the clinic's clock (`TIME_ZONE = 'Africa/Tunis'` in `settings.py`). When you upgrade a database from before migration `0025`, back it up, stop the server, run `migrate`, then start the new code. The migration keeps the clock time of every stored visit. Visits show an hour off if the old code runs on a migrated database, or the new code on one that isn't. Docker Compose migrates by itself when the backend starts.

### 6. Install frontend dependencies

```bash
cd ../front-end
npm install
```

---

## Running the Project

Run four processes, each in its own terminal:

```bash
# 1. Redis (from the repository root)
docker compose up -d redis

# 2. Django ASGI server (HTTP + WebSockets)
cd pcdental
python -m daphne -b 0.0.0.0 -p 8000 mysite.asgi:application

# 3. Celery worker (AI analysis)
cd pcdental
celery -A mysite worker -l info -P solo     # -P solo is required on Windows

# 4. Frontend
cd front-end
npm run dev
```

| Service | URL |
|---|---|
| Frontend | http://localhost:5173 |
| Backend API | http://localhost:8000 |
| WebSocket | ws://localhost:8000/ws/chat/ |
| Django admin | http://localhost:8000/admin/ |

### Quick health check

1. Register a dentist and a patient, then link them with the dentist code.
2. As the dentist, upload a panoramic radiograph (PNG/JPG) for the patient.
3. Watch the Celery terminal until the job reaches `draft_ready`.
4. Open the case: check the overlays, then review, edit and confirm the report.
5. Send a message between the two accounts to check the WebSocket.

If the AI pipeline fails, check the OpenRouter key, the YOLO weights path, Redis, PostgreSQL and the Celery logs.

---

## Run with Docker

The whole stack (PostgreSQL, Redis, Django/Daphne, the Celery worker and the frontend) runs with Docker Compose.

1. Create `pcdental/.env` from `pcdental/.env.example` and set at least `SECRET_KEY` and `API_KEY`. Compose sets the database, Redis and HTTPS settings itself. Put `SECRET_KEY` in single quotes (`SECRET_KEY='...'`): Compose expands `$` in `.env` values, and generated keys can contain it.
2. Put the YOLO weights at `pcdental/models/yolov8m-seg.pt`. They are mounted into the worker and never copied into an image.
3. Start everything:

   ```bash
   docker compose up --build          # build the images locally
   # or use the images published by CI:
   docker compose pull && docker compose up
   ```

The frontend is on http://localhost:5173 and the API on http://localhost:8000. Data lives in the `postgres-data` and `media` volumes; `docker compose down -v` deletes them.

To check that the running stack works, run `bash scripts/smoke-test.sh` from the repository root (Git Bash on Windows). It waits for the backend, then checks the migrations, static files, registering and logging in through the API, the frontend routes and the Celery worker, and prints PASS or FAIL for each. It leaves a throwaway `smoke_<number>` dentist account in the database.

`docker compose pull` needs the images to be published and readable: GHCR packages start private, so either make them public in the package settings or run `docker login ghcr.io` first. The optional `env_file` entry needs Docker Compose 2.24 or newer.

---

## Testing

Every pull request and push to `main` runs the CI workflow (`.github/workflows/ci.yml`): backend checks and tests, frontend lint and build, Docker image builds, and a smoke test that starts the whole stack with Docker Compose and runs `scripts/smoke-test.sh` against it. Only the parts that changed are checked; the `CI summary` job reports the overall result.

To run the same checks locally:

```bash
# Backend (needs PostgreSQL and Redis running, and SECRET_KEY / DB_* set)
cd pcdental
python manage.py check
python manage.py makemigrations --check --dry-run
python manage.py test dentapp

# Frontend
cd ../front-end
npm ci
npm run lint
npm run build
```

CI installs `requirements-base.txt`, which leaves out the YOLO/PyTorch stack; the tests mock the model.

---

## Security and Privacy Notes

- JWT authentication on all protected endpoints. Refresh tokens are rotated and blacklisted.
- Login and registration are rate-limited (`THROTTLE_LOGIN_RATE`, `THROTTLE_REGISTER_RATE`).
- Role-based permissions restrict access to linked patients' data. Admin endpoints need a staff account.
- Medical files are served only through authenticated endpoints.
- Security headers (CSP, Referrer-Policy) are set by middleware.
- Clinically sourced training radiographs were anonymised. Don't send patient identifiers to external report-generation services.
- API keys belong in `.env`, never in source code.

---

## Notebooks

| Notebook | Purpose |
|---|---|
| [`notebooks/yolo_results (1).ipynb`](<notebooks/yolo_results (1).ipynb>) | YOLOv8m-seg evaluation |
| [`notebooks/d-mode_results.ipynb`](notebooks/d-mode_results.ipynb) | D-MODE evaluation: COCO metrics, per-class AP, threshold sweep, confusion matrices, error taxonomy |

---

## Contributors

- Mourad Kraiem
- Amine Fathallah
- Mohamed Yassin Ghaoui

**Supervisor:** Dr. Hanen Balti

Developed as a Design and Development Project at the National School of Computer Science (ENSI), University of Manouba. Academic year 2025/2026.

---

## Disclaimer

This platform is an academic prototype for educational and research use. AI-generated outputs are not medical diagnoses and must always be reviewed and validated by a qualified dentist.
