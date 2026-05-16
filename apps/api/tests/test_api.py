from app.main import get_aois, health, post_chat
from app.models import ChatRequest, MissionBrief


def test_health():
    assert health() == {"status": "ok"}


def test_aois():
    payload = get_aois()
    assert {item.id for item in payload} == {"archipelago-sea", "north-karelia", "lapland"}


def test_chat_requires_clarification():
    payload = post_chat(ChatRequest(message="Need a plan", aoi_id="lapland", brief=MissionBrief()))
    assert payload.ready_for_plan is False
    assert payload.reply == "What is the mission objective?"


def test_chat_generates_plan_when_complete():
    brief = MissionBrief(
        objective="Secure the crossing",
        forces="One platoon with drones",
        roe="Weapons hold near civilians",
        timeline="By 0600 tomorrow",
    )
    payload = post_chat(ChatRequest(message="Proceed", aoi_id="north-karelia", brief=brief))
    assert payload.ready_for_plan is True
    assert payload.plan and payload.plan.map_actions
