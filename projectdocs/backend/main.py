from fastapi import FastAPI, HTTPException, Depends, status, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.responses import JSONResponse
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, EmailStr
from typing import Optional, List, Any, Dict
from datetime import datetime, timedelta
from passlib.context import CryptContext
from jose import JWTError, jwt
import os, uuid, base64, boto3
from botocore.exceptions import ClientError

# ─── CONFIG ───────────────────────────────────────────
SECRET_KEY      = os.getenv("SECRET_KEY", "change-this-secret-key-in-production-min-32-chars")
ALGORITHM       = "HS256"
TOKEN_EXPIRE    = 60 * 24 * 7   # 7 days in minutes
MONGO_URL       = os.getenv("MONGO_URL", "mongodb://localhost:27017")
DB_NAME         = os.getenv("DB_NAME", "projectdocs")
AWS_BUCKET      = os.getenv("AWS_BUCKET", "")
AWS_REGION      = os.getenv("AWS_REGION", "ap-south-1")
FRONTEND_URL    = os.getenv("FRONTEND_URL", "http://localhost:3000")

pwd_ctx  = CryptContext(schemes=["bcrypt"], deprecated="auto")
bearer   = HTTPBearer()
app      = FastAPI(title="ProjectDocs API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[FRONTEND_URL, "http://localhost:3000", "http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ─── DATABASE ─────────────────────────────────────────
client: AsyncIOMotorClient = None
db = None

@app.on_event("startup")
async def startup():
    global client, db
    client = AsyncIOMotorClient(MONGO_URL)
    db = client[DB_NAME]
    # Indexes
    await db.users.create_index("email", unique=True)
    await db.projects.create_index([("org_id", 1), ("created_at", -1)])
    await db.documents.create_index([("project_id", 1), ("doc_id", 1)])
    await db.table_rows.create_index([("project_id", 1), ("doc_id", 1)])
    await db.uat_cases.create_index([("project_id", 1)])
    await db.assets.create_index([("project_id", 1)])
    # Seed default org and admin if none exist
    if not await db.organisations.find_one({}):
        org_id = str(uuid.uuid4())
        await db.organisations.insert_one({
            "_id": org_id, "name": "Demo Organisation",
            "plan": "professional", "created_at": datetime.utcnow().isoformat()
        })
        await db.users.insert_one({
            "_id": str(uuid.uuid4()), "org_id": org_id,
            "name": "Admin User", "email": "admin@projectdocs.com",
            "password": pwd_ctx.hash("Admin@1234"), "role": "admin",
            "created_at": datetime.utcnow().isoformat()
        })
        await db.users.insert_one({
            "_id": str(uuid.uuid4()), "org_id": org_id,
            "name": "Sarah Chen", "email": "pm@projectdocs.com",
            "password": pwd_ctx.hash("PM@1234"), "role": "pm",
            "created_at": datetime.utcnow().isoformat()
        })
        await db.users.insert_one({
            "_id": str(uuid.uuid4()), "org_id": org_id,
            "name": "Michael Torres", "email": "client@projectdocs.com",
            "password": pwd_ctx.hash("Client@1234"), "role": "client",
            "created_at": datetime.utcnow().isoformat()
        })

@app.on_event("shutdown")
async def shutdown():
    client.close()

# ─── HELPERS ──────────────────────────────────────────
def new_id(): return str(uuid.uuid4())
def now():    return datetime.utcnow().isoformat()

def make_token(user_id: str, org_id: str, role: str):
    return jwt.encode({
        "sub": user_id, "org": org_id, "role": role,
        "exp": datetime.utcnow() + timedelta(minutes=TOKEN_EXPIRE)
    }, SECRET_KEY, algorithm=ALGORITHM)

async def get_current_user(creds: HTTPAuthorizationCredentials = Depends(bearer)):
    try:
        payload = jwt.decode(creds.credentials, SECRET_KEY, algorithms=[ALGORITHM])
        user = await db.users.find_one({"_id": payload["sub"]})
        if not user: raise HTTPException(status_code=401, detail="User not found")
        return user
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid token")

def clean(doc):
    """Convert MongoDB doc to JSON-safe dict"""
    if doc is None: return None
    doc["id"] = doc.pop("_id", str(uuid.uuid4()))
    return doc

def require_role(*roles):
    async def checker(user=Depends(get_current_user)):
        if user["role"] not in roles:
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        return user
    return checker

# ─── AUTH ─────────────────────────────────────────────
class LoginRequest(BaseModel):
    email: str
    password: str

class RegisterRequest(BaseModel):
    name: str
    email: str
    password: str
    role: str = "pm"
    org_name: Optional[str] = None   # for first user — creates new org
    org_id: Optional[str] = None     # for invited users — joins existing org

@app.post("/auth/login")
async def login(req: LoginRequest):
    user = await db.users.find_one({"email": req.email.lower().strip()})
    if not user or not pwd_ctx.verify(req.password, user["password"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    token = make_token(user["_id"], user["org_id"], user["role"])
    return {"token": token, "user": {
        "id": user["_id"], "name": user["name"],
        "email": user["email"], "role": user["role"], "org_id": user["org_id"]
    }}

@app.post("/auth/register")
async def register(req: RegisterRequest):
    if len(req.password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters")
    existing = await db.users.find_one({"email": req.email.lower().strip()})
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")

    # Create org if new, or join existing
    if req.org_id:
        org = await db.organisations.find_one({"_id": req.org_id})
        if not org: raise HTTPException(status_code=404, detail="Organisation not found")
        org_id = req.org_id
    else:
        org_id = new_id()
        await db.organisations.insert_one({
            "_id": org_id,
            "name": req.org_name or f"{req.name}'s Organisation",
            "plan": "starter",
            "created_at": now()
        })

    user = {
        "_id": new_id(), "org_id": org_id, "name": req.name,
        "email": req.email.lower().strip(),
        "password": pwd_ctx.hash(req.password),
        "role": req.role, "created_at": now()
    }
    await db.users.insert_one(user)
    token = make_token(user["_id"], org_id, req.role)
    return {"token": token, "user": {
        "id": user["_id"], "name": user["name"],
        "email": user["email"], "role": user["role"], "org_id": org_id
    }}

@app.get("/auth/me")
async def me(user=Depends(get_current_user)):
    return clean(dict(user))

# ─── USERS ────────────────────────────────────────────
@app.get("/users")
async def list_users(user=Depends(get_current_user)):
    users = await db.users.find({"org_id": user["org_id"]}).to_list(200)
    return [clean({k:v for k,v in u.items() if k != "password"}) for u in users]

@app.put("/users/{user_id}")
async def update_user(user_id: str, data: Dict[str, Any], user=Depends(require_role("admin"))):
    data.pop("password", None)  # cannot update password via this route
    await db.users.update_one({"_id": user_id, "org_id": user["org_id"]}, {"$set": data})
    return {"ok": True}

@app.delete("/users/{user_id}")
async def delete_user(user_id: str, user=Depends(require_role("admin"))):
    await db.users.delete_one({"_id": user_id, "org_id": user["org_id"]})
    return {"ok": True}

# ─── ORGANISATIONS ────────────────────────────────────
@app.get("/org")
async def get_org(user=Depends(get_current_user)):
    org = await db.organisations.find_one({"_id": user["org_id"]})
    return clean(org)

@app.put("/org")
async def update_org(data: Dict[str, Any], user=Depends(require_role("admin"))):
    await db.organisations.update_one({"_id": user["org_id"]}, {"$set": data})
    return {"ok": True}

# ─── PROJECTS ─────────────────────────────────────────
class ProjectModel(BaseModel):
    name: str
    client: str
    manager: str = ""
    start_date: str = ""
    end_date: str = ""
    project_type: str = "Software Development"
    budget: str = ""
    team_members: str = ""
    client_contacts: str = ""
    phase: str = "initiation"
    progress: int = 0
    status: str = "active"

@app.get("/projects")
async def list_projects(user=Depends(get_current_user)):
    query = {"org_id": user["org_id"]}
    if user["role"] == "client":
        query["client_contacts"] = {"$regex": user["email"], "$options": "i"}
    projects = await db.projects.find(query).sort("created_at", -1).to_list(500)
    # Enrich with stats
    result = []
    for p in projects:
        p = clean(p)
        open_risks = await db.table_rows.count_documents({
            "project_id": p["id"], "doc_id": "risk-register",
            "data.status": "Open"
        })
        pending_uat = await db.uat_cases.count_documents({
            "project_id": p["id"], "status": "Pending"
        })
        doc_count = await db.documents.count_documents({"project_id": p["id"]})
        p["open_risks"] = open_risks
        p["pending_uat"] = pending_uat
        p["doc_count"] = doc_count
        result.append(p)
    return result

@app.post("/projects")
async def create_project(proj: ProjectModel, user=Depends(require_role("admin", "pm"))):
    doc = {
        "_id": new_id(), "org_id": user["org_id"],
        "created_by": user["_id"], "created_at": now(),
        **proj.dict()
    }
    await db.projects.insert_one(doc)
    return clean(doc)

@app.get("/projects/{project_id}")
async def get_project(project_id: str, user=Depends(get_current_user)):
    p = await db.projects.find_one({"_id": project_id, "org_id": user["org_id"]})
    if not p: raise HTTPException(404, "Project not found")
    return clean(p)

@app.put("/projects/{project_id}")
async def update_project(project_id: str, data: Dict[str, Any], user=Depends(require_role("admin","pm"))):
    data.pop("_id", None); data.pop("org_id", None)
    data["updated_at"] = now()
    await db.projects.update_one({"_id": project_id, "org_id": user["org_id"]}, {"$set": data})
    return {"ok": True}

@app.delete("/projects/{project_id}")
async def delete_project(project_id: str, user=Depends(require_role("admin","pm"))):
    await db.projects.delete_one({"_id": project_id, "org_id": user["org_id"]})
    # Cascade delete
    await db.documents.delete_many({"project_id": project_id})
    await db.table_rows.delete_many({"project_id": project_id})
    await db.uat_cases.delete_many({"project_id": project_id})
    await db.assets.delete_many({"project_id": project_id})
    return {"ok": True}

# ─── DOCUMENTS (Form-based) ───────────────────────────
@app.get("/projects/{project_id}/documents")
async def list_documents(project_id: str, user=Depends(get_current_user)):
    docs = await db.documents.find({"project_id": project_id}).to_list(1000)
    return [clean(d) for d in docs]

@app.post("/projects/{project_id}/documents")
async def save_document(project_id: str, data: Dict[str, Any], user=Depends(get_current_user)):
    phase  = data.get("phase")
    doc_id = data.get("doc_id")
    # Count existing versions
    version = await db.documents.count_documents({
        "project_id": project_id, "phase": phase, "doc_id": doc_id
    }) + 1
    doc = {
        "_id": new_id(), "project_id": project_id,
        "phase": phase, "doc_id": doc_id, "version": version,
        "data": data.get("data", {}),
        "saved_by": user["_id"], "saved_at": now()
    }
    await db.documents.insert_one(doc)
    return clean(doc)

@app.get("/projects/{project_id}/documents/{phase}/{doc_id}")
async def get_document(project_id: str, phase: str, doc_id: str, user=Depends(get_current_user)):
    docs = await db.documents.find({
        "project_id": project_id, "phase": phase, "doc_id": doc_id
    }).sort("version", -1).to_list(50)
    return [clean(d) for d in docs]

# ─── TABLE ROWS ───────────────────────────────────────
@app.get("/projects/{project_id}/rows/{phase}/{doc_id}")
async def get_rows(project_id: str, phase: str, doc_id: str, user=Depends(get_current_user)):
    rows = await db.table_rows.find({
        "project_id": project_id, "phase": phase, "doc_id": doc_id
    }).to_list(2000)
    return [clean(r) for r in rows]

@app.post("/projects/{project_id}/rows")
async def add_row(project_id: str, data: Dict[str, Any], user=Depends(get_current_user)):
    row = {
        "_id": new_id(), "project_id": project_id,
        "phase": data.get("phase"), "doc_id": data.get("doc_id"),
        "data": data.get("data", {}),
        "created_by": user["_id"], "created_at": now()
    }
    await db.table_rows.insert_one(row)
    return clean(row)

@app.put("/projects/{project_id}/rows/{row_id}")
async def update_row(project_id: str, row_id: str, data: Dict[str, Any], user=Depends(get_current_user)):
    await db.table_rows.update_one(
        {"_id": row_id, "project_id": project_id},
        {"$set": {"data": data.get("data", {}), "updated_at": now()}}
    )
    return {"ok": True}

@app.delete("/projects/{project_id}/rows/{row_id}")
async def delete_row(project_id: str, row_id: str, user=Depends(get_current_user)):
    await db.table_rows.delete_one({"_id": row_id, "project_id": project_id})
    return {"ok": True}

# ─── UAT CASES ────────────────────────────────────────
@app.get("/projects/{project_id}/uat")
async def get_uat(project_id: str, user=Depends(get_current_user)):
    cases = await db.uat_cases.find({"project_id": project_id}).sort("created_at", 1).to_list(500)
    return [clean(c) for c in cases]

@app.post("/projects/{project_id}/uat")
async def add_uat(project_id: str, data: Dict[str, Any], user=Depends(require_role("admin","pm"))):
    case = {
        "_id": new_id(), "project_id": project_id,
        **data, "created_by": user["_id"], "created_at": now()
    }
    await db.uat_cases.insert_one(case)
    return clean(case)

@app.put("/projects/{project_id}/uat/{case_id}")
async def update_uat(project_id: str, case_id: str, data: Dict[str, Any], user=Depends(get_current_user)):
    data["updated_at"] = now()
    await db.uat_cases.update_one({"_id": case_id, "project_id": project_id}, {"$set": data})
    return {"ok": True}

@app.delete("/projects/{project_id}/uat/{case_id}")
async def delete_uat(project_id: str, case_id: str, user=Depends(require_role("admin","pm"))):
    await db.uat_cases.delete_one({"_id": case_id, "project_id": project_id})
    return {"ok": True}

# ─── ASSETS ───────────────────────────────────────────
@app.get("/projects/{project_id}/assets")
async def get_assets(project_id: str, user=Depends(get_current_user)):
    assets = await db.assets.find({"project_id": project_id}).to_list(500)
    return [clean(a) for a in assets]

@app.post("/projects/{project_id}/assets")
async def add_asset(project_id: str, data: Dict[str, Any], user=Depends(get_current_user)):
    asset = {
        "_id": new_id(), "project_id": project_id,
        **data, "created_by": user["_id"], "created_at": now()
    }
    await db.assets.insert_one(asset)
    return clean(asset)

@app.put("/projects/{project_id}/assets/{asset_id}")
async def update_asset(project_id: str, asset_id: str, data: Dict[str, Any], user=Depends(get_current_user)):
    data["updated_at"] = now()
    await db.assets.update_one({"_id": asset_id, "project_id": project_id}, {"$set": data})
    return {"ok": True}

@app.delete("/projects/{project_id}/assets/{asset_id}")
async def delete_asset(project_id: str, asset_id: str, user=Depends(get_current_user)):
    await db.assets.delete_one({"_id": asset_id, "project_id": project_id})
    return {"ok": True}

# ─── FILE UPLOAD ──────────────────────────────────────
@app.post("/upload")
async def upload_file(file: UploadFile = File(...), user=Depends(get_current_user)):
    """Upload file to AWS S3 or return base64 if S3 not configured"""
    contents = await file.read()
    if AWS_BUCKET:
        try:
            s3 = boto3.client("s3", region_name=AWS_REGION)
            key = f"{user['org_id']}/{new_id()}_{file.filename}"
            s3.put_object(Bucket=AWS_BUCKET, Key=key, Body=contents,
                         ContentType=file.content_type)
            url = f"https://{AWS_BUCKET}.s3.{AWS_REGION}.amazonaws.com/{key}"
            return {"url": url, "key": key, "name": file.filename}
        except ClientError as e:
            raise HTTPException(500, f"S3 upload failed: {str(e)}")
    else:
        # Fallback: return base64 (suitable for small images in dev)
        b64 = base64.b64encode(contents).decode()
        data_url = f"data:{file.content_type};base64,{b64}"
        return {"url": data_url, "name": file.filename}

# ─── DASHBOARD STATS ──────────────────────────────────
@app.get("/dashboard")
async def dashboard(user=Depends(get_current_user)):
    org_id = user["org_id"]
    projects = await db.projects.find({"org_id": org_id}).to_list(500)
    project_ids = [p["_id"] for p in projects]
    open_risks    = await db.table_rows.count_documents({"project_id": {"$in": project_ids}, "doc_id": "risk-register", "data.status": "Open"})
    pending_uat   = await db.uat_cases.count_documents({"project_id": {"$in": project_ids}, "status": "Pending"})
    total_docs    = await db.documents.count_documents({"project_id": {"$in": project_ids}})
    total_users   = await db.users.count_documents({"org_id": org_id})
    return {
        "total_projects": len(projects),
        "open_risks": open_risks,
        "pending_uat": pending_uat,
        "total_docs": total_docs,
        "total_users": total_users,
    }

# ─── HEALTH CHECK ─────────────────────────────────────
@app.get("/health")
async def health():
    return {"status": "ok", "version": "1.0.0", "time": now()}
