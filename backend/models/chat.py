from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class Payload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Attachment(Payload):
    name: str = Field(min_length=1, max_length=120)
    data: str = Field(min_length=4, max_length=4_194_304)

    @field_validator("name")
    @classmethod
    def filename(cls, value):
        if not value.isprintable() or "/" in value or "\\" in value:
            raise ValueError("Invalid filename")
        return value


class Prompt(Payload):
    chat_id: UUID
    request_id: UUID
    message: str = Field(min_length=1, max_length=12000, pattern=r"^[^\x00]+$")
    mode: Literal["general", "study", "coding", "finance", "research", "productivity", "creative"] = "general"
    source_id: UUID | None = None
    before_id: UUID | None = None
    attachment: Attachment | None = None
    share_with_gemini: Literal[True]
    agent: bool = False
    reference: str | None = Field(default=None,max_length=24000)
    document_ids: list[UUID] = Field(default_factory=list,max_length=2)

    @model_validator(mode="after")
    def branch(self):
        if (self.source_id is None) != (self.before_id is None) or self.source_id == self.chat_id:
            raise ValueError("A branch needs a source chat and a message")
        return self


class Change(Payload):
    action: Literal["rename", "pin", "delete"]
    value: str = Field(min_length=1, max_length=160)
    confirmed: bool = False
