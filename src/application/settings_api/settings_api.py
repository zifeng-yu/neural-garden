from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from . import settings_service

router = APIRouter()


class HealthResponse(BaseModel):
    status: Literal["ok"]


@router.get("/health", response_model=HealthResponse)
def health():
    return settings_service.check_health()
