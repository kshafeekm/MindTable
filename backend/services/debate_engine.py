"""
MindTable Debate Engine v3
Natural conversation flow with time-based simulation.
Simulates weeks/months of meetings in minutes.
"""

import json
import uuid
from datetime import datetime, timezone
from typing import List, Dict, Optional
from openai import OpenAI

from config import Config
from services.memory import SessionMemory


MODE_INSTRUCTIONS = {
    'validate': "VALIDATION session. Stress-test the proposal. Find weaknesses, risks, missing data. Be constructively critical.",
    'debate': "DEBATE session. Take a clear position and argue it. Challenge others with evidence. Be persuasive but respectful.",
    'brainstorm': "BRAINSTORM session. Build on ideas creatively. Suggest novel approaches. No idea is too bold.",
    'review': "REVIEW session. Analyze from your expertise. Provide structured feedback: strengths, weaknesses, recommendations.",
    'advise': "ADVISORY session. Offer your best guidance. Be direct about what you would do and why.",
}

ENV_DEFAULTS = {
    'boardroom': {'between_behavior': 'Team consultations, financial analysis, competitor research, customer conversations'},
    'parliament': {'between_behavior': 'Media coverage, lobbying, coalition talks, public polling, constituent meetings'},
    'investment': {'between_behavior': 'Due diligence, market analysis, reference checks, financial modeling'},
    'legal': {'between_behavior': 'Precedent research, draft opinions, specialist consultations'},
    'research': {'between_behavior': 'Experiments, data analysis, prototyping, peer review'},
    'custom': {'between_behavior': 'Independent research and reflection'},
}

DURATION_WEEKS = {
    '1 day': 0.2,
    '1 week': 1,
    '2 weeks': 2,
    '1 month': 4,
    '2 months': 8,
    '3 months': 12,
}

FREQ_PER_WEEK = {
    'Daily': 5,
    '3x/week': 3,
    '2x/week': 2,
    'Weekly': 1,
    'Biweekly': 0.5,
}

VALID_ENVIRONMENTS = set(ENV_DEFAULTS.keys())
VALID_MODES = set(MODE_INSTRUCTIONS.keys())
MAX_DOCUMENT_CHARS = 15000


def calculate_meetings(duration: str, frequency: str) -> int:
    """Shared duration × frequency → meeting count. Must match the frontend."""
    weeks = DURATION_WEEKS.get(duration, 4)
    per_week = FREQ_PER_WEEK.get(frequency, 1)
    return max(1, round(weeks * per_week))


def _strip_json_fence(content: str) -> str:
    text = (content or '').strip()
    if text.startswith('```'):
        text = text.split('\n', 1)[1].rsplit('```', 1)[0].strip()
    return text


class DebateEngine:
    def __init__(self):
        self.default_client = OpenAI(api_key=Config.LLM_API_KEY, base_url=Config.LLM_BASE_URL)
        self.default_model = Config.LLM_MODEL_NAME

    def _get_client_for_agent(self, agent: Dict) -> tuple:
        model_id = agent.get('model_id', 'default')
        if model_id and model_id != 'default':
            try:
                from services.model_registry import ModelRegistry
                return ModelRegistry.get_client(model_id)
            except Exception:
                pass
        return (self.default_client, self.default_model)

    def _llm_call(self, messages: list, temperature: float = 0.7, max_tokens: int = 500, client=None, model=None):
        """Unified LLM call helper"""
        c = client or self.default_client
        m = model or self.default_model
        response = c.chat.completions.create(model=m, messages=messages, temperature=temperature, max_tokens=max_tokens)
        msg = response.choices[0].message
        content = (msg.content or '').strip()
        if not content and hasattr(msg, 'reasoning_content') and msg.reasoning_content:
            content = msg.reasoning_content.strip()
        return content or "[No response]"

    # ── Session Management ──

    def create_session(self, user_role: str, environment: str, session_mode: str, topic: str, agents: List[Dict], documents: str = '', simulate_duration: str = '1 month', meeting_frequency: str = 'Weekly') -> str:
        session_id = f'session_{uuid.uuid4().hex[:12]}'
        memory = SessionMemory(session_id)

        environment = environment if environment in VALID_ENVIRONMENTS else 'custom'
        session_mode = session_mode if session_mode in VALID_MODES else 'debate'
        total_meetings = calculate_meetings(simulate_duration, meeting_frequency)

        env_defaults = ENV_DEFAULTS.get(environment, ENV_DEFAULTS['custom'])

        memory.set_session_config({
            'user_role': user_role,
            'environment': environment,
            'session_mode': session_mode,
            'topic': topic,
            'documents': (documents or '')[:MAX_DOCUMENT_CHARS],
            'simulate_duration': simulate_duration,
            'meeting_frequency': meeting_frequency,
            'total_meetings': total_meetings,
            'current_meeting': 0,
            'between_behavior': env_defaults['between_behavior'],
            'events': [],
            'between_developments': [],
            'status': 'ready',
        })

        for agent in agents:
            memory.add_agent(
                name=agent.get('name', 'Unknown'),
                role=agent.get('role', 'Participant'),
                personality=agent.get('personality', ''),
                stance=agent.get('stance', 'Neutral'),
                knowledge_base=agent.get('knowledgeBase', agent.get('knowledge_base', '')),
                model_id=agent.get('model_id', agent.get('modelId', 'default')),
            )

        return session_id

    def suggest_agents(self, user_role: str, environment: str, session_mode: str, topic: str, available_roles: List[str], documents: str = '') -> List[Dict]:
        """AI reads documents + topic and suggests real participants"""
        prompt = f"""You are setting up a {session_mode} session for a {user_role}.

Topic: "{topic}"

{f"Documents provided by the user (extract names and roles if mentioned):{chr(10)}{documents[:5000]}" if documents else "No supporting documents provided."}

Available role types: {', '.join(available_roles) if available_roles else 'Any relevant roles'}

Instructions:
1. If the documents mention specific people by name, USE THOSE NAMES and their actual roles
2. For roles not mentioned in documents, generate realistic full names
3. Suggest 4-7 participants who should be in this {session_mode}
4. Each participant needs a clear reason WHY they're needed for THIS specific topic

Return a JSON array:
[{{"name": "Sarah Chen", "role": "CFO", "stance": "Skeptical", "reason": "Budget approval needed — she'll push back on the $500K without clear ROI", "personality": "Data-driven, risk-averse, demands hard numbers before committing"}}]

Return valid JSON only."""

        try:
            content = self._llm_call([
                {"role": "system", "content": "Extract real names from documents when available. Generate realistic names otherwise. Return only valid JSON arrays."},
                {"role": "user", "content": prompt},
            ], temperature=0.7, max_tokens=2500)
            return json.loads(_strip_json_fence(content))
        except Exception:
            return [{"name": f"Participant {i+1}", "role": r, "stance": "Neutral", "reason": "Key stakeholder", "personality": "Professional"} for i, r in enumerate(available_roles[:6])]

    # ── Natural Conversation Meeting ──

    def run_meeting(self, session_id: str) -> Dict:
        """Run a full meeting with natural conversation flow"""
        memory = SessionMemory(session_id)
        config = memory.get_session_config()
        if not config:
            raise ValueError("Session not found")

        agents = memory.get_agents()
        meeting_num = config.get('current_meeting', 0) + 1
        total = config.get('total_meetings', 8)

        if meeting_num > total:
            raise ValueError("All meetings completed")

        config['current_meeting'] = meeting_num
        config['status'] = 'in_meeting'
        memory.set_session_config(config)

        # Generate between-meeting developments (after meeting 1)
        between_context = ''
        if meeting_num > 1:
            between_context = self._simulate_between_meetings(config, agents, memory, meeting_num)
            config.setdefault('between_developments', []).append({
                'before_meeting': meeting_num,
                'developments': between_context,
            })
            memory.set_session_config(config)

        # Run natural conversation
        all_messages = []
        mode = MODE_INSTRUCTIONS.get(config['session_mode'], MODE_INSTRUCTIONS['debate'])

        # Ask the orchestrator LLM to plan the conversation flow
        conversation_plan = self._plan_conversation(config, agents, meeting_num, total, between_context)

        # Execute the conversation plan
        for turn in conversation_plan:
            agent_name = turn.get('speaker')
            agent = next((a for a in agents if a['name'] == agent_name), agents[0])

            agent_client, agent_model = self._get_client_for_agent(agent)
            is_reasoning = any(r in agent.get('model_id', '') for r in ['k2.5', 'k2', 'o3', 'reasoner'])
            temp = 1.0 if is_reasoning else 0.8

            system_prompt = self._build_agent_prompt(agent, config, mode, meeting_num, total, between_context, turn.get('direction', ''))
            recent = memory.get_messages(limit=25)

            llm_msgs = [{"role": "system", "content": system_prompt}]
            for msg in recent:
                if msg.get('is_user'):
                    llm_msgs.append({"role": "user", "content": f"[{config['user_role']}]: {msg['content']}"})
                elif msg.get('agent_name') == agent['name']:
                    llm_msgs.append({"role": "assistant", "content": msg['content']})
                else:
                    llm_msgs.append({"role": "user", "content": f"[{msg.get('agent_name')} — {msg.get('agent_role')}]: {msg['content']}"})

            llm_msgs.append({"role": "user", "content": turn.get('prompt', 'Continue the discussion. Be concise (2-3 sentences).')})

            try:
                content = self._llm_call(llm_msgs, temperature=temp, max_tokens=300, client=agent_client, model=agent_model)
            except Exception as e:
                content = f"[Unable to respond: {str(e)[:80]}]"

            msg_id = memory.add_message(
                agent_name=agent['name'], agent_role=agent['role'],
                content=content, round_num=meeting_num, is_user=False, agent_id=agent['id'],
            )

            all_messages.append({
                'id': msg_id, 'agent': agent['name'], 'role': agent['role'],
                'content': content, 'meeting': meeting_num, 'isUser': False,
                'phase': turn.get('phase', 'discussion'),
            })

        config['status'] = 'between_meetings' if meeting_num < total else 'completed'
        memory.set_session_config(config)

        return {
            'meeting': meeting_num,
            'total_meetings': total,
            'messages': all_messages,
            'status': config['status'],
            'between_context': between_context if meeting_num > 1 else None,
            'simulated_week': f"Week {meeting_num}" if config.get('meeting_frequency') == 'Weekly' else f"Meeting {meeting_num}",
        }

    def _plan_conversation(self, config: Dict, agents: List[Dict], meeting_num: int, total: int, between_context: str) -> List[Dict]:
        """AI plans natural conversation flow — who speaks when and about what"""
        agent_names = [a['name'] for a in agents]
        agent_roles = {a['name']: a['role'] for a in agents}

        prompt = f"""Plan a natural meeting conversation for this scenario:

Topic: {config['topic']}
Meeting {meeting_num} of {total} ({config.get('simulate_duration', '1 month')} simulation)
Session type: {config['session_mode']}
Participants: {', '.join(f"{a['name']} ({a['role']}, {a.get('stance', 'Neutral')})" for a in agents)}
{f"Since last meeting: {between_context}" if between_context else "This is the first meeting."}

Plan 8-15 conversation turns. Make it natural:
- Not everyone speaks the same amount
- Some turns are responses/pushback to the previous speaker
- Include moments of agreement AND disagreement
- Build toward some resolution by the end
- Key people on opposing sides should directly engage each other

Return JSON array:
[{{"speaker": "Sarah Chen", "phase": "opening", "direction": "Share initial position on the proposal", "prompt": "Share your initial take. Be direct. 2-3 sentences."}}]

Phases: opening, exploration, tension, resolution, closing
Return valid JSON only."""

        try:
            content = self._llm_call([
                {"role": "system", "content": "You are a meeting facilitator planning natural conversation flow. Return only valid JSON arrays."},
                {"role": "user", "content": prompt},
            ], temperature=0.8, max_tokens=2000)
            plan = json.loads(_strip_json_fence(content))
            # Validate speakers exist
            valid_names = {a['name'] for a in agents}
            return [t for t in plan if t.get('speaker') in valid_names]
        except Exception:
            # Fallback: simple round-robin
            turns = []
            phases = ['opening', 'exploration', 'tension', 'resolution', 'closing']
            for i, agent in enumerate(agents * 2):
                phase = phases[min(i // max(1, len(agents) // 2), len(phases) - 1)]
                turns.append({
                    'speaker': agent['name'],
                    'phase': phase,
                    'direction': '',
                    'prompt': f"Continue the discussion naturally. Phase: {phase}. Be concise (2-3 sentences).",
                })
            return turns[:12]

    def _simulate_between_meetings(self, config: Dict, agents: List[Dict], memory: SessionMemory, next_meeting: int) -> str:
        """Simulate what happened between meetings"""
        events = config.get('events', [])
        between_behavior = config.get('between_behavior', 'Independent research')

        prompt = f"""Between meeting {next_meeting - 1} and meeting {next_meeting} of a {config['session_mode']} about "{config['topic']}":

Participants: {', '.join(f"{a['name']} ({a['role']})" for a in agents)}
Time between meetings: {config.get('meeting_frequency', 'Weekly')}
Typical activities: {between_behavior}
{f"External events: {'; '.join(events)}" if events else ""}

Generate 2-4 brief developments that happened between meetings. These should:
- Be specific and realistic
- Reference actual participants by name
- Include at least one piece of new information that could shift the discussion
- Naturally lead to evolution in the next meeting

Format as bullet points. Be concise."""

        try:
            return self._llm_call([
                {"role": "system", "content": "Generate realistic between-meeting developments. Be specific and concise."},
                {"role": "user", "content": prompt},
            ], temperature=0.9, max_tokens=300)
        except Exception:
            return "Participants continued their independent analysis since the last meeting."

    # ── User Actions ──

    def add_user_message(self, session_id: str, content: str, generate_replies: bool = True) -> Dict:
        memory = SessionMemory(session_id)
        config = memory.get_session_config()
        if not config:
            raise ValueError("Session not found")
        meeting = config.get('current_meeting', 0)
        msg_id = memory.add_message(
            agent_name=config.get('user_role', 'User'), agent_role='User',
            content=content, round_num=meeting, is_user=True,
        )
        user_msg = {
            'id': msg_id,
            'agent': config.get('user_role', 'User'),
            'role': 'You',
            'content': content,
            'meeting': meeting,
            'isUser': True,
        }
        replies = self._generate_user_replies(memory, config, content, meeting) if generate_replies else []
        return {'user_message': user_msg, 'replies': replies}

    def _generate_user_replies(self, memory: SessionMemory, config: Dict, user_content: str, meeting: int) -> List[Dict]:
        """Have one or two agents respond immediately to a user interjection."""
        agents = memory.get_agents()
        if not agents:
            return []

        mode = MODE_INSTRUCTIONS.get(config.get('session_mode', 'debate'), MODE_INSTRUCTIONS['debate'])
        responders = agents[:2]
        roster = ', '.join(f"{a['name']} ({a['role']})" for a in agents)
        try:
            pick = self._llm_call([
                {"role": "system", "content": "Pick who should answer a meeting interjection. Return only a JSON array of 1 or 2 names."},
                {"role": "user", "content": (
                    f"The {config.get('user_role', 'user')} just said: \"{user_content[:800]}\"\n"
                    f"Participants: {roster}\n"
                    "Return a JSON array of 1 or 2 exact participant names."
                )},
            ], temperature=0.3, max_tokens=120)
            names = json.loads(_strip_json_fence(pick))
            matched = [a for a in agents if a['name'] in names]
            if matched:
                responders = matched[:2]
        except Exception:
            pass

        replies = []
        for agent in responders:
            agent_client, agent_model = self._get_client_for_agent(agent)
            system_prompt = self._build_agent_prompt(
                agent, config, mode, meeting or 1,
                config.get('total_meetings', 1), '',
                f"The {config.get('user_role', 'user')} just said: {user_content}. Reply directly.",
            )
            recent = memory.get_messages(limit=25)
            llm_msgs = [{"role": "system", "content": system_prompt}]
            for msg in recent:
                if msg.get('is_user'):
                    llm_msgs.append({"role": "user", "content": f"[{config['user_role']}]: {msg['content']}"})
                elif msg.get('agent_name') == agent['name']:
                    llm_msgs.append({"role": "assistant", "content": msg['content']})
                else:
                    llm_msgs.append({"role": "user", "content": f"[{msg.get('agent_name')} — {msg.get('agent_role')}]: {msg['content']}"})
            llm_msgs.append({"role": "user", "content": "Reply to the latest interjection in 2-3 sentences. Stay in character."})
            try:
                content = self._llm_call(llm_msgs, temperature=0.8, max_tokens=300, client=agent_client, model=agent_model)
            except Exception as e:
                content = f"[Unable to respond: {str(e)[:80]}]"
            msg_id = memory.add_message(
                agent_name=agent['name'], agent_role=agent['role'],
                content=content, round_num=meeting, is_user=False, agent_id=agent['id'],
            )
            replies.append({
                'id': msg_id, 'agent': agent['name'], 'role': agent['role'],
                'content': content, 'meeting': meeting, 'isUser': False,
            })
        return replies

    def inject_event(self, session_id: str, event: str) -> Dict:
        memory = SessionMemory(session_id)
        config = memory.get_session_config()
        if not config:
            raise ValueError("Session not found")
        config.setdefault('events', []).append(event)
        memory.set_session_config(config)
        return {'event': event, 'total_events': len(config['events'])}

    # ── Summary & Report ──

    def generate_summary(self, session_id: str) -> Dict:
        memory = SessionMemory(session_id)
        config = memory.get_session_config()
        if not config:
            raise ValueError("Session not found")
        agents = memory.get_agents()
        messages = memory.get_messages()
        stats = memory.get_stats()

        transcript = '\n'.join([
            f"[Meeting {m['round_num']}] {m['agent_name']} ({m['agent_role']}): {m['content']}"
            for m in messages
        ])

        prompt = f"""Analyze this {config['session_mode']} simulation and generate a comprehensive decision summary.

Topic: {config['topic']}
User: {config['user_role']}
Environment: {config['environment']}
Duration simulated: {config.get('simulate_duration', 'Unknown')}
Meetings held: {config.get('current_meeting', 0)} of {config.get('total_meetings', 0)}
Participants: {', '.join(f"{a['name']} ({a['role']})" for a in agents)}
{f"Events injected: {'; '.join(config.get('events', []))}" if config.get('events') else ""}
{f"Between-meeting developments: {json.dumps(config.get('between_developments', []))[:1000]}" if config.get('between_developments') else ""}

Transcript:
{transcript[:10000]}

Generate JSON:
{{
  "title": "Decision summary title",
  "consensus": "What the group agreed on (or 'No clear consensus')",
  "dissent": "Key disagreements or unresolved concerns",
  "key_insights": ["insight 1", "insight 2", ...],
  "action_items": [{{"owner": "Name (Role)", "action": "What they should do", "deadline": "When"}}],
  "risk_factors": ["risk 1", "risk 2", ...],
  "stance_evolution": [{{"name": "Name", "role": "Role", "initial": "Starting position", "final": "Ending position", "shift_reason": "What changed their mind"}}],
  "recommendation": "2-3 sentence final recommendation to the {config['user_role']}",
  "next_steps": "What should happen after this simulation"
}}

Return valid JSON only."""

        try:
            content = self._llm_call([
                {"role": "system", "content": "Expert facilitator. Summarize simulations into actionable reports. Return only valid JSON."},
                {"role": "user", "content": prompt},
            ], temperature=0.3, max_tokens=3000)
            summary = json.loads(_strip_json_fence(content))
        except Exception as e:
            summary = {"title": "Decision Summary", "consensus": "Unable to generate", "dissent": str(e), "key_insights": [], "action_items": [], "risk_factors": [], "stance_evolution": [], "recommendation": "Please retry.", "next_steps": ""}

        summary['stats'] = stats
        summary['meta'] = {
            'topic': config['topic'],
            'session_mode': config['session_mode'],
            'user_role': config['user_role'],
            'environment': config['environment'],
            'simulate_duration': config.get('simulate_duration'),
            'meetings_held': config.get('current_meeting', 0),
            'total_meetings': config.get('total_meetings', 0),
            'events_injected': config.get('events', []),
        }
        summary['agents'] = [{'name': a['name'], 'role': a['role'], 'stance': a.get('stance', 'Neutral')} for a in agents]

        memory.set_meta('summary', json.dumps(summary))
        return summary

    def generate_report(self, session_id: str) -> Dict:
        """Generate a full markdown report from the simulation"""
        memory = SessionMemory(session_id)
        config = memory.get_session_config()
        if not config:
            raise ValueError("Session not found")
        agents = memory.get_agents()
        messages = memory.get_messages()
        stats = memory.get_stats()

        # Get summary first
        summary_raw = memory.get_meta('summary')
        summary = json.loads(summary_raw) if summary_raw else self.generate_summary(session_id)

        transcript = '\n'.join([
            f"[Meeting {m['round_num']}] {m['agent_name']} ({m['agent_role']}): {m['content']}"
            for m in messages
        ])

        prompt = f"""Write a professional decision report based on this simulation.

Topic: {config['topic']}
User: {config['user_role']}
Duration: {config.get('simulate_duration', 'Unknown')} simulated
Meetings: {config.get('current_meeting', 0)} sessions
Participants: {', '.join(f"{a['name']} ({a['role']})" for a in agents)}
Summary: {json.dumps(summary)[:3000]}

Transcript highlights:
{transcript[:6000]}

Write a structured report in Markdown with these sections:
1. **Executive Summary** — 2-3 paragraphs overview
2. **Key Discussion Points** — Major themes and arguments
3. **Participant Positions** — How each person's stance evolved
4. **Areas of Agreement** — What was decided
5. **Unresolved Issues** — What still needs work
6. **Recommended Actions** — Specific next steps with owners
7. **Risk Assessment** — Key risks identified
8. **Conclusion** — Final recommendation

Write professionally. Use participant names. Be specific with numbers and facts from the discussion.
Do NOT use markdown code blocks. Just write the markdown directly."""

        try:
            report_md = self._llm_call([
                {"role": "system", "content": "You write professional executive decision reports. Use clear, concise business language."},
                {"role": "user", "content": prompt},
            ], temperature=0.3, max_tokens=4000)
        except Exception as e:
            report_md = f"# Decision Report\n\nError generating report: {str(e)}"

        report = {
            'report_id': f'report_{uuid.uuid4().hex[:12]}',
            'session_id': session_id,
            'markdown': report_md,
            'summary': summary,
            'meta': summary.get('meta', {}),
            'generated_at': datetime.now(timezone.utc).isoformat(),
        }

        memory.set_meta('report', json.dumps(report))
        return report

    def get_session(self, session_id: str) -> Optional[Dict]:
        memory = SessionMemory(session_id)
        config = memory.get_session_config()
        if not config:
            return None
        return {
            'session_id': session_id,
            'config': config,
            'agents': memory.get_agents(),
            'messages': memory.get_messages(),
            'stats': memory.get_stats(),
        }

    # ── Prompt Building ──

    def _build_agent_prompt(self, agent: Dict, config: Dict, mode: str, meeting: int, total: int, between_context: str, direction: str) -> str:
        parts = [
            f"You are {agent['name']}, {agent['role']}.",
            f"Personality: {agent.get('personality', 'Professional and thoughtful')}.",
            f"Your stance: {agent.get('stance', 'Neutral')}.",
            f"\nTopic: {config['topic']}",
            f"This is meeting {meeting} of {total} over {config.get('simulate_duration', 'several weeks')}.",
            f"The {config['user_role']} initiated this {config['session_mode']} session.",
        ]

        if agent.get('knowledge_base'):
            parts.append(f"\nYour background:\n{agent['knowledge_base'][:2000]}")
        if config.get('documents'):
            parts.append(f"\nShared documents:\n{config['documents'][:2000]}")
        if between_context:
            parts.append(f"\nSince last meeting:\n{between_context}")
        if direction:
            parts.append(f"\nFacilitator note: {direction}")

        parts.append(f"\n{mode}")
        parts.append(
            "\nRules: Stay in character. Be concise (2-3 sentences). "
            "Reference others by name. Your position CAN evolve. "
            "Speak naturally like a real person in a meeting. Don't repeat what's been said."
        )
        return '\n'.join(parts)
