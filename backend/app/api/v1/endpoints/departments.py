"""
app/api/v1/endpoints/departments.py
Department registry - DB-backed CRUD so admins can create departments and
assign users to them. Feeds the M8 Heatmap's department grouping.
"""
import logging

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.user import Department, User, UserRole
from app.api.v1.endpoints.auth import get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(tags=["Departments"])

_DEPARTMENT_ROLES = (UserRole.admin, UserRole.it_head)


def _require_department_role(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role not in _DEPARTMENT_ROLES:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not allowed to manage departments")
    return current_user


class DepartmentIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)


class DepartmentOut(BaseModel):
    id: int
    name: str

    model_config = {"from_attributes": True}


@router.get("", status_code=200, response_model=list[DepartmentOut])
def list_departments(db: Session = Depends(get_db), current_user: User = Depends(_require_department_role)):
    return db.query(Department).order_by(Department.name).all()


@router.post("", status_code=201, response_model=DepartmentOut)
def create_department(data: DepartmentIn, db: Session = Depends(get_db),
                       current_user: User = Depends(_require_department_role)):
    name = data.name.strip()
    existing = db.query(Department).filter(Department.name.ilike(name)).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A department with this name already exists")
    dept = Department(name=name)
    db.add(dept)
    db.commit()
    db.refresh(dept)
    logger.info(f"[DEPARTMENTS] Created department id={dept.id} name={dept.name} by {current_user.email}")
    return dept


@router.delete("/{department_id}", status_code=200)
def delete_department(department_id: int, db: Session = Depends(get_db),
                       current_user: User = Depends(_require_department_role)):
    dept = db.query(Department).filter(Department.id == department_id).first()
    if not dept:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Department not found")
    in_use = db.query(User).filter(User.department_id == department_id).count()
    if in_use:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"{in_use} user(s) are assigned to this department - reassign them first",
        )
    db.delete(dept)
    db.commit()
    logger.info(f"[DEPARTMENTS] Deleted department id={department_id} by {current_user.email}")
    return {"status": "deleted", "department_id": department_id}
