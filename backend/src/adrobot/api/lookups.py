"""Read-only lists feeding the Creator form's pickers (`plans/plan.md` D7).

NOTE: these routes pass Keitaro's lists straight through; there is no business rule for a
service to hold.
"""

from typing import Annotated

from fastapi import APIRouter, Depends

from adrobot.api.dependencies import get_keitaro_client
from adrobot.api.schemas import ErrorBody, OfferOption, Option
from adrobot.keitaro.client import KeitaroClient

router = APIRouter(
    prefix="/api",
    tags=["lookups"],
    responses={502: {"model": ErrorBody, "description": "The Keitaro call failed"}},
)

KeitaroDep = Annotated[KeitaroClient, Depends(get_keitaro_client)]


@router.get("/offers")
async def list_offers(keitaro: KeitaroDep) -> list[OfferOption]:
    """All Keitaro offers (Keitaro does not paginate them)."""
    return [
        OfferOption(id=o.id, name=o.name, state=o.state, country=o.country)
        for o in await keitaro.list_offers()
    ]


@router.get("/domains")
async def list_domains(keitaro: KeitaroDep) -> list[Option]:
    """All Keitaro domains."""
    return [Option(id=d.id, name=d.name) for d in await keitaro.list_domains()]


@router.get("/groups")
async def list_groups(keitaro: KeitaroDep) -> list[Option]:
    """Keitaro campaign groups."""
    return [Option(id=g.id, name=g.name) for g in await keitaro.list_groups()]


@router.get("/traffic-sources")
async def list_traffic_sources(keitaro: KeitaroDep) -> list[Option]:
    """All Keitaro traffic sources."""
    return [Option(id=t.id, name=t.name) for t in await keitaro.list_traffic_sources()]
