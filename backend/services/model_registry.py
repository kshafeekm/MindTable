"""
MindTable Model Registry
Manages multiple LLM providers for per-agent model assignment.
"""

import os
from typing import Dict, Optional
from openai import OpenAI
from config import Config


# Pre-defined model providers
MODEL_PROVIDERS = {
    # OpenAI
    'gpt-4o': {'provider': 'openai', 'model': 'gpt-4o', 'label': 'GPT-4o', 'base_url': 'https://api.openai.com/v1', 'env_key': 'LLM_API_KEY'},
    'gpt-4o-mini': {'provider': 'openai', 'model': 'gpt-4o-mini', 'label': 'GPT-4o Mini', 'base_url': 'https://api.openai.com/v1', 'env_key': 'LLM_API_KEY'},
    'gpt-4.1': {'provider': 'openai', 'model': 'gpt-4.1', 'label': 'GPT-4.1', 'base_url': 'https://api.openai.com/v1', 'env_key': 'LLM_API_KEY'},
    'gpt-4.1-mini': {'provider': 'openai', 'model': 'gpt-4.1-mini', 'label': 'GPT-4.1 Mini', 'base_url': 'https://api.openai.com/v1', 'env_key': 'LLM_API_KEY'},
    'o3-mini': {'provider': 'openai', 'model': 'o3-mini', 'label': 'o3-mini', 'base_url': 'https://api.openai.com/v1', 'env_key': 'LLM_API_KEY'},

    # Anthropic Claude (via OpenAI-compatible API)
    'claude-sonnet-4': {'provider': 'anthropic', 'model': 'claude-sonnet-4-20250514', 'label': 'Claude Sonnet 4', 'base_url': 'https://api.anthropic.com/v1/', 'env_key': 'ANTHROPIC_API_KEY'},
    'claude-opus-4': {'provider': 'anthropic', 'model': 'claude-opus-4-20250514', 'label': 'Claude Opus 4', 'base_url': 'https://api.anthropic.com/v1/', 'env_key': 'ANTHROPIC_API_KEY'},
    'claude-haiku-3.5': {'provider': 'anthropic', 'model': 'claude-3-5-haiku-20241022', 'label': 'Claude 3.5 Haiku', 'base_url': 'https://api.anthropic.com/v1/', 'env_key': 'ANTHROPIC_API_KEY'},

    # Google Gemini (via OpenAI-compatible API)
    'gemini-2.5-pro': {'provider': 'google', 'model': 'gemini-2.5-pro-preview-06-05', 'label': 'Gemini 2.5 Pro', 'base_url': 'https://generativelanguage.googleapis.com/v1beta/openai/', 'env_key': 'GOOGLE_API_KEY'},
    'gemini-2.5-flash': {'provider': 'google', 'model': 'gemini-2.5-flash-preview-05-20', 'label': 'Gemini 2.5 Flash', 'base_url': 'https://generativelanguage.googleapis.com/v1beta/openai/', 'env_key': 'GOOGLE_API_KEY'},

    # DeepSeek
    'deepseek-chat': {'provider': 'deepseek', 'model': 'deepseek-chat', 'label': 'DeepSeek V3', 'base_url': 'https://api.deepseek.com/v1', 'env_key': 'DEEPSEEK_API_KEY'},
    'deepseek-reasoner': {'provider': 'deepseek', 'model': 'deepseek-reasoner', 'label': 'DeepSeek R1', 'base_url': 'https://api.deepseek.com/v1', 'env_key': 'DEEPSEEK_API_KEY'},

    # Alibaba Qwen (via DashScope OpenAI-compatible API)
    'qwen-plus': {'provider': 'qwen', 'model': 'qwen-plus', 'label': 'Qwen Plus', 'base_url': 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', 'env_key': 'QWEN_API_KEY'},
    'qwen-turbo': {'provider': 'qwen', 'model': 'qwen-turbo', 'label': 'Qwen Turbo', 'base_url': 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', 'env_key': 'QWEN_API_KEY'},
    'qwen-max': {'provider': 'qwen', 'model': 'qwen-max', 'label': 'Qwen Max', 'base_url': 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', 'env_key': 'QWEN_API_KEY'},
    'qwen3-235b': {'provider': 'qwen', 'model': 'qwen3-235b-a22b', 'label': 'Qwen3 235B', 'base_url': 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', 'env_key': 'QWEN_API_KEY'},
    'qwen3-32b': {'provider': 'qwen', 'model': 'qwen3-32b', 'label': 'Qwen3 32B', 'base_url': 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', 'env_key': 'QWEN_API_KEY'},

    # Moonshot Kimi
    'kimi-k2.5': {'provider': 'kimi', 'model': 'kimi-k2.5', 'label': 'Kimi K2.5', 'base_url': 'https://api.moonshot.ai/v1', 'env_key': 'KIMI_API_KEY'},
    'kimi-k2': {'provider': 'kimi', 'model': 'kimi-k2', 'label': 'Kimi K2', 'base_url': 'https://api.moonshot.ai/v1', 'env_key': 'KIMI_API_KEY'},
    'moonshot-v1-8k': {'provider': 'kimi', 'model': 'moonshot-v1-8k', 'label': 'Moonshot V1 8K', 'base_url': 'https://api.moonshot.ai/v1', 'env_key': 'KIMI_API_KEY'},
    'moonshot-v1-128k': {'provider': 'kimi', 'model': 'moonshot-v1-128k', 'label': 'Moonshot V1 128K', 'base_url': 'https://api.moonshot.ai/v1', 'env_key': 'KIMI_API_KEY'},

    # MiniMax
    'minimax-text-01': {'provider': 'minimax', 'model': 'MiniMax-Text-01', 'label': 'MiniMax Text 01', 'base_url': 'https://api.minimaxi.chat/v1', 'env_key': 'MINIMAX_API_KEY'},
    'minimax-m1': {'provider': 'minimax', 'model': 'MiniMax-M1-80k', 'label': 'MiniMax M1 (reasoning)', 'base_url': 'https://api.minimaxi.chat/v1', 'env_key': 'MINIMAX_API_KEY'},

    # Groq (fast inference)
    'llama-3.3-70b': {'provider': 'groq', 'model': 'llama-3.3-70b-versatile', 'label': 'Llama 3.3 70B (Groq)', 'base_url': 'https://api.groq.com/openai/v1', 'env_key': 'GROQ_API_KEY'},

    # Local / Ollama
    'ollama-llama3': {'provider': 'ollama', 'model': 'llama3', 'label': 'Llama 3 (Local)', 'base_url': 'http://localhost:11434/v1', 'env_key': None},
    'ollama-mistral': {'provider': 'ollama', 'model': 'mistral', 'label': 'Mistral (Local)', 'base_url': 'http://localhost:11434/v1', 'env_key': None},

    # Default (uses .env config)
    'default': {'provider': 'default', 'model': None, 'label': 'Default (from .env)', 'base_url': None, 'env_key': 'LLM_API_KEY'},
}


class ModelRegistry:
    """Manages LLM clients for different model providers"""

    _clients: Dict[str, OpenAI] = {}

    @classmethod
    def get_available_models(cls) -> list:
        """Return models that have API keys configured"""
        available = []
        for model_id, config in MODEL_PROVIDERS.items():
            env_key = config.get('env_key')
            has_key = True

            if env_key:
                has_key = bool(os.environ.get(env_key))
            elif config['provider'] == 'ollama':
                has_key = True  # Ollama doesn't need a key

            available.append({
                'id': model_id,
                'label': config['label'],
                'provider': config['provider'],
                'available': has_key,
            })

        return available

    @classmethod
    def get_client(cls, model_id: str = 'default') -> tuple:
        """Get OpenAI client + model name for a given model ID.
        Returns (client, model_name)"""

        if model_id not in MODEL_PROVIDERS:
            model_id = 'default'

        config = MODEL_PROVIDERS[model_id]

        # Default: use .env settings
        if model_id == 'default' or config['provider'] == 'default':
            return (
                OpenAI(api_key=Config.LLM_API_KEY, base_url=Config.LLM_BASE_URL),
                Config.LLM_MODEL_NAME,
            )

        # Get API key
        env_key = config.get('env_key')
        api_key = os.environ.get(env_key) if env_key else 'ollama'

        if not api_key:
            # Fallback to default if key not configured
            return (
                OpenAI(api_key=Config.LLM_API_KEY, base_url=Config.LLM_BASE_URL),
                Config.LLM_MODEL_NAME,
            )

        # Create or reuse client
        cache_key = f"{config['base_url']}:{api_key[:8]}"
        if cache_key not in cls._clients:
            cls._clients[cache_key] = OpenAI(
                api_key=api_key,
                base_url=config['base_url'],
            )

        return (cls._clients[cache_key], config['model'])

    @classmethod
    def add_custom_provider(cls, model_id: str, label: str, base_url: str, api_key: str, model_name: str):
        """Add a custom model provider at runtime"""
        MODEL_PROVIDERS[model_id] = {
            'provider': 'custom',
            'model': model_name,
            'label': label,
            'base_url': base_url,
            'env_key': None,
        }
        # Store key directly in client cache
        cls._clients[f"{base_url}:{api_key[:8]}"] = OpenAI(
            api_key=api_key,
            base_url=base_url,
        )
