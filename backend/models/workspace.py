from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

Language = Literal["en", "ta", "ta-en"]


class Preferences(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    display_name: str = Field(min_length=1, max_length=80)
    language: Language

    @field_validator("display_name")
    @classmethod
    def safe_text(cls, value: str) -> str:
        if not value.isprintable():
            raise ValueError("Use a printable name")
        return value


class Workspace(BaseModel):
    user_id: UUID
    display_name: str = Field(max_length=80)
    language: Language
    timezone: str
