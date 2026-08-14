from services.memory import SessionMemory


def test_get_messages_limit_returns_latest(tmp_path):
    memory = SessionMemory('test_latest', db_dir=str(tmp_path))
    memory.set_session_config({'topic': 'demo'})
    for i in range(5):
        memory.add_message('A', 'Role', f'msg-{i}', round_num=1)

    latest = memory.get_messages(limit=2)
    assert [m['content'] for m in latest] == ['msg-3', 'msg-4']

    all_msgs = memory.get_messages()
    assert [m['content'] for m in all_msgs] == [f'msg-{i}' for i in range(5)]


def test_agents_and_stats(tmp_path):
    memory = SessionMemory('test_stats', db_dir=str(tmp_path))
    memory.add_agent('Sarah Chen', 'CFO', personality='Cautious', stance='Skeptical')
    memory.add_message('You', 'User', 'hello', is_user=True)
    memory.add_message('Sarah Chen', 'CFO', 'reply')

    agents = memory.get_agents()
    assert len(agents) == 1
    assert agents[0]['personality'] == 'Cautious'

    stats = memory.get_stats()
    assert stats['agent_count'] == 1
    assert stats['total_messages'] == 2
    assert stats['user_messages'] == 1
