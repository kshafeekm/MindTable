"""
MindTable Memory Layer - SQLite-based session persistence
No external dependencies. Zero infrastructure.
"""

import sqlite3
import json
import os
import uuid
from datetime import datetime
from typing import List, Dict, Optional


class SessionMemory:
    """Lightweight session memory using SQLite"""

    def __init__(self, session_id: str, db_dir: str = None):
        self.session_id = session_id
        if db_dir is None:
            db_dir = os.path.join(os.path.dirname(__file__), '..', 'sessions')
        os.makedirs(db_dir, exist_ok=True)
        self.db_path = os.path.join(db_dir, f'{session_id}.db')
        self._init_db()

    def _init_db(self):
        with self._conn() as conn:
            conn.executescript('''
                CREATE TABLE IF NOT EXISTS session_meta (
                    key TEXT PRIMARY KEY,
                    value TEXT
                );

                CREATE TABLE IF NOT EXISTS agents (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    role TEXT NOT NULL,
                    personality TEXT DEFAULT '',
                    stance TEXT DEFAULT 'Neutral',
                    knowledge_base TEXT DEFAULT '',
                    model_id TEXT DEFAULT 'default',
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS messages (
                    id TEXT PRIMARY KEY,
                    agent_id TEXT,
                    agent_name TEXT,
                    agent_role TEXT,
                    content TEXT NOT NULL,
                    round_num INTEGER DEFAULT 0,
                    is_user INTEGER DEFAULT 0,
                    created_at TEXT DEFAULT CURRENT_TIMESTAMP
                );

                CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
                    content, agent_name, agent_role
                );
            ''')

    def _conn(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    # ── Session Meta ──

    def set_meta(self, key: str, value: str):
        with self._conn() as conn:
            conn.execute(
                'INSERT OR REPLACE INTO session_meta (key, value) VALUES (?, ?)',
                (key, value)
            )

    def get_meta(self, key: str) -> Optional[str]:
        with self._conn() as conn:
            row = conn.execute('SELECT value FROM session_meta WHERE key = ?', (key,)).fetchone()
            return row['value'] if row else None

    def set_session_config(self, config: Dict):
        self.set_meta('config', json.dumps(config))

    def get_session_config(self) -> Optional[Dict]:
        raw = self.get_meta('config')
        return json.loads(raw) if raw else None

    # ── Agents ──

    def add_agent(self, name: str, role: str, personality: str = '', stance: str = 'Neutral', knowledge_base: str = '', model_id: str = 'default') -> str:
        agent_id = f'agent_{uuid.uuid4().hex[:8]}'
        with self._conn() as conn:
            conn.execute(
                'INSERT INTO agents (id, name, role, personality, stance, knowledge_base, model_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
                (agent_id, name, role, personality, stance, knowledge_base, model_id)
            )
        return agent_id

    def get_agents(self) -> List[Dict]:
        with self._conn() as conn:
            rows = conn.execute('SELECT * FROM agents ORDER BY created_at').fetchall()
            return [dict(r) for r in rows]

    def get_agent(self, agent_id: str) -> Optional[Dict]:
        with self._conn() as conn:
            row = conn.execute('SELECT * FROM agents WHERE id = ?', (agent_id,)).fetchone()
            return dict(row) if row else None

    def update_agent(self, agent_id: str, **kwargs):
        allowed = {'name', 'role', 'personality', 'stance', 'knowledge_base'}
        updates = {k: v for k, v in kwargs.items() if k in allowed}
        if not updates:
            return
        set_clause = ', '.join(f'{k} = ?' for k in updates)
        values = list(updates.values()) + [agent_id]
        with self._conn() as conn:
            conn.execute(f'UPDATE agents SET {set_clause} WHERE id = ?', values)

    def remove_agent(self, agent_id: str):
        with self._conn() as conn:
            conn.execute('DELETE FROM agents WHERE id = ?', (agent_id,))

    # ── Messages ──

    def add_message(self, agent_name: str, agent_role: str, content: str, round_num: int = 0, is_user: bool = False, agent_id: str = None) -> str:
        msg_id = f'msg_{uuid.uuid4().hex[:8]}'
        created_at = datetime.now().isoformat(timespec='milliseconds')
        with self._conn() as conn:
            conn.execute(
                'INSERT INTO messages (id, agent_id, agent_name, agent_role, content, round_num, is_user, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                (msg_id, agent_id, agent_name, agent_role, content, round_num, 1 if is_user else 0, created_at)
            )
            # Also index for full-text search
            conn.execute(
                'INSERT INTO messages_fts (content, agent_name, agent_role) VALUES (?, ?, ?)',
                (content, agent_name, agent_role)
            )
        return msg_id

    def get_messages(self, limit: int = None, round_num: int = None) -> List[Dict]:
        with self._conn() as conn:
            query = 'SELECT * FROM messages'
            params: list = []
            if round_num is not None:
                query += ' WHERE round_num = ?'
                params.append(round_num)
            if limit:
                query += ' ORDER BY created_at DESC, rowid DESC LIMIT ?'
                params.append(limit)
                rows = conn.execute(query, params).fetchall()
                return list(reversed([dict(r) for r in rows]))
            query += ' ORDER BY created_at, rowid'
            rows = conn.execute(query, params).fetchall()
            return [dict(r) for r in rows]

    def get_conversation_for_agent(self, agent_name: str, last_n: int = 50) -> List[Dict]:
        """Get recent conversation context for an agent to reason about"""
        with self._conn() as conn:
            rows = conn.execute(
                'SELECT agent_name, agent_role, content, round_num, is_user FROM messages ORDER BY created_at DESC, rowid DESC LIMIT ?',
                (last_n,)
            ).fetchall()
            return [dict(r) for r in reversed(rows)]

    def search_messages(self, query: str, limit: int = 20) -> List[Dict]:
        with self._conn() as conn:
            rows = conn.execute(
                'SELECT * FROM messages_fts WHERE messages_fts MATCH ? LIMIT ?',
                (query, limit)
            ).fetchall()
            return [dict(r) for r in rows]

    def get_round_count(self) -> int:
        with self._conn() as conn:
            row = conn.execute('SELECT MAX(round_num) as max_round FROM messages').fetchone()
            return row['max_round'] or 0

    def get_stats(self) -> Dict:
        with self._conn() as conn:
            msg_count = conn.execute('SELECT COUNT(*) as c FROM messages').fetchone()['c']
            agent_count = conn.execute('SELECT COUNT(*) as c FROM agents').fetchone()['c']
            round_count = self.get_round_count()
            user_msgs = conn.execute('SELECT COUNT(*) as c FROM messages WHERE is_user = 1').fetchone()['c']
            return {
                'total_messages': msg_count,
                'agent_count': agent_count,
                'total_rounds': round_count,
                'user_messages': user_msgs,
            }
