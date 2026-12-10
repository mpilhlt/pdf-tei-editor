"""
Registry of metadata fields per variant.

The core registers its base set for all documents (``variant_ids=None``); plugins register fields for
their variants. For a variant, the fields are the base set with the variant's fields added and core
fields with the same id replaced.
"""

import threading
from dataclasses import dataclass
from typing import Optional

from .fields import MetadataField


@dataclass(frozen=True)
class _Registration:
    source: str
    variant_ids: Optional[tuple[str, ...]]
    fields: tuple[MetadataField, ...]


class MetadataFieldRegistry:
    """Fields per variant, contributed by the core and by plugins."""

    _instance: Optional["MetadataFieldRegistry"] = None
    _instance_lock = threading.Lock()

    def __init__(self) -> None:
        self._registrations: list[_Registration] = []
        self._lock = threading.Lock()

    @classmethod
    def get_instance(cls) -> "MetadataFieldRegistry":
        """The process-wide registry, with the core base set registered."""
        with cls._instance_lock:
            if cls._instance is None:
                registry = cls()
                from .core_fields import CORE_FIELDS, CORE_SOURCE
                registry.register(None, CORE_FIELDS, CORE_SOURCE)
                cls._instance = registry
            return cls._instance

    def register(self, variant_ids: Optional[list[str] | tuple[str, ...]], fields: list[MetadataField] | tuple[MetadataField, ...], source: str) -> None:
        """
        Register fields.

        Args:
            variant_ids: Variants the fields apply to; None for all documents (the core base set)
            fields: The fields; a field with the id of a base field replaces it for these variants
            source: Who registers them (plugin id); a new registration of the same source and
                variants replaces the earlier one
        """
        ids = [f.id for f in fields]
        if len(ids) != len(set(ids)):
            raise ValueError(f"Duplicate field ids in the fields registered by {source}")
        key = tuple(variant_ids) if variant_ids is not None else None
        with self._lock:
            self._registrations = [r for r in self._registrations if not (r.source == source and r.variant_ids == key)]
            self._registrations.append(_Registration(source, key, tuple(fields)))

    def unregister(self, source: str) -> None:
        """Remove all fields registered by ``source``."""
        with self._lock:
            self._registrations = [r for r in self._registrations if r.source != source]

    def fields_for(self, variant_id: Optional[str]) -> list[MetadataField]:
        """
        The fields of a variant: the base set, with the variant's fields added and base fields
        replaced by id. A replaced field keeps the position of the base field; added fields follow
        in registration order (the header editor sorts by ``section`` and ``order``).
        """
        with self._lock:
            registrations = list(self._registrations)
        merged: dict[str, MetadataField] = {}
        for reg in registrations:
            if reg.variant_ids is None:
                for f in reg.fields:
                    merged[f.id] = f
        if variant_id:
            for reg in registrations:
                if reg.variant_ids is not None and variant_id in reg.variant_ids:
                    for f in reg.fields:
                        merged[f.id] = f
        return list(merged.values())

    def variant_sources(self, variant_id: Optional[str]) -> list[str]:
        """Sources (core, plugin ids) that contribute fields to a variant."""
        with self._lock:
            return [r.source for r in self._registrations if r.variant_ids is None or (variant_id and variant_id in r.variant_ids)]


def register_metadata_fields(variant_ids: list[str], fields: list[MetadataField], source: str) -> None:
    """Register metadata fields for the given variants (plugin API)."""
    MetadataFieldRegistry.get_instance().register(variant_ids, fields, source)


def unregister_metadata_fields(source: str) -> None:
    """Remove the metadata fields registered by ``source`` (plugin API)."""
    MetadataFieldRegistry.get_instance().unregister(source)


def get_metadata_fields(variant_id: Optional[str]) -> list[MetadataField]:
    """The metadata fields of a variant (plugin API)."""
    return MetadataFieldRegistry.get_instance().fields_for(variant_id)
