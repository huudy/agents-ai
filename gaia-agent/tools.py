"""
GAIA Agent - Tools Module
Provides all the tools the agent can use to answer GAIA benchmark questions.
"""

import base64
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import traceback
from pathlib import Path
from typing import Any

import requests
from bs4 import BeautifulSoup

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------
SCORING_API = "https://agents-course-unit4-scoring.hf.space"
CACHE_DIR = Path(tempfile.gettempdir()) / "gaia_files"
CACHE_DIR.mkdir(exist_ok=True)


# ===================================================================
# 1. Web / Tavily Search
# ===================================================================

def tavily_search(query: str, max_results: int = 5, search_depth: str = "advanced") -> str:
    """Search the web using Tavily API. Returns a formatted string of results."""
    from tavily import TavilyClient
    api_key = os.getenv("TAVILY_API_KEY")
    if not api_key:
        return "ERROR: TAVILY_API_KEY not set."
    client = TavilyClient(api_key=api_key)
    try:
        result = client.search(
            query=query,
            max_results=max_results,
            search_depth=search_depth,
            include_answer=True,
        )
        parts = []
        if result.get("answer"):
            parts.append(f"Tavily Summary Answer: {result['answer']}")
        for i, r in enumerate(result.get("results", []), 1):
            parts.append(
                f"\n--- Result {i} ---\n"
                f"Title: {r.get('title', 'N/A')}\n"
                f"URL: {r.get('url', 'N/A')}\n"
                f"Content: {r.get('content', 'N/A')[:1500]}"
            )
        return "\n".join(parts) if parts else "No results found."
    except Exception as e:
        return f"Tavily search error: {e}"


# ===================================================================
# 2. Webpage Fetching / Reading
# ===================================================================

def fetch_webpage(url: str, max_chars: int = 15000) -> str:
    """Fetch and extract text content from a webpage."""
    try:
        headers = {
            "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                          "AppleWebKit/537.36 (KHTML, like Gecko) "
                          "Chrome/120.0.0.0 Safari/537.36"
        }
        resp = requests.get(url, headers=headers, timeout=30)
        resp.raise_for_status()

        soup = BeautifulSoup(resp.text, "html.parser")
        # Remove scripts and styles
        for tag in soup(["script", "style", "nav", "footer", "header"]):
            tag.decompose()

        text = soup.get_text(separator="\n", strip=True)
        # Clean up whitespace
        text = re.sub(r"\n{3,}", "\n\n", text)
        if len(text) > max_chars:
            text = text[:max_chars] + "\n\n[...truncated...]"
        return text
    except Exception as e:
        return f"Error fetching {url}: {e}"


def wikipedia_search(query: str, max_chars: int = 12000) -> str:
    """Search Wikipedia and return the article content."""
    try:
        # Use Wikipedia API to search 
        search_url = "https://en.wikipedia.org/w/api.php"
        wiki_headers = {"User-Agent": "GAIAAgent/1.0 (educational project; contact@example.com)"}
        params = {
            "action": "query",
            "list": "search",
            "srsearch": query,
            "format": "json",
            "srlimit": 3,
        }
        resp = requests.get(search_url, params=params, headers=wiki_headers, timeout=15)
        resp.raise_for_status()
        results = resp.json().get("query", {}).get("search", [])

        if not results:
            return f"No Wikipedia articles found for: {query}"

        # Get the top article content
        title = results[0]["title"]
        content_params = {
            "action": "query",
            "prop": "extracts",
            "exintro": False,
            "explaintext": True,
            "titles": title,
            "format": "json",
        }
        resp = requests.get(search_url, params=content_params, headers=wiki_headers, timeout=15)
        resp.raise_for_status()
        pages = resp.json().get("query", {}).get("pages", {})
        for page_id, page_data in pages.items():
            extract = page_data.get("extract", "")
            if extract:
                result = f"Wikipedia: {title}\n\n{extract}"
                if len(result) > max_chars:
                    result = result[:max_chars] + "\n\n[...truncated...]"
                return result
        return f"Wikipedia article found ({title}) but no text content."
    except Exception as e:
        return f"Wikipedia search error: {e}"


def wikipedia_page(title: str, max_chars: int = 15000) -> str:
    """Fetch a specific Wikipedia page by exact title."""
    try:
        search_url = "https://en.wikipedia.org/w/api.php"
        wiki_headers = {"User-Agent": "GAIAAgent/1.0 (educational project; contact@example.com)"}
        params = {
            "action": "query",
            "prop": "extracts",
            "exintro": False,
            "explaintext": True,
            "titles": title,
            "format": "json",
        }
        resp = requests.get(search_url, params=params, headers=wiki_headers, timeout=15)
        resp.raise_for_status()
        pages = resp.json().get("query", {}).get("pages", {})
        for page_id, page_data in pages.items():
            extract = page_data.get("extract", "")
            if extract:
                result = f"Wikipedia: {page_data.get('title', title)}\n\n{extract}"
                if len(result) > max_chars:
                    result = result[:max_chars] + "\n\n[...truncated...]"
                return result
        return f"No content for Wikipedia page: {title}"
    except Exception as e:
        return f"Wikipedia page error: {e}"


# ===================================================================
# 3. YouTube Transcript
# ===================================================================

def youtube_transcript(video_url_or_id: str) -> str:
    """Get the transcript of a YouTube video."""
    try:
        from youtube_transcript_api import YouTubeTranscriptApi

        # Extract video ID from URL
        video_id = video_url_or_id
        if "youtube.com" in video_url_or_id or "youtu.be" in video_url_or_id:
            match = re.search(r"(?:v=|youtu\.be/)([a-zA-Z0-9_-]{11})", video_url_or_id)
            if match:
                video_id = match.group(1)

        ytt_api = YouTubeTranscriptApi()
        transcript = ytt_api.fetch(video_id)
        parts = []
        for entry in transcript.snippets:
            ts = f"[{entry.start:.1f}s]"
            parts.append(f"{ts} {entry.text}")
        text = "\n".join(parts)
        if len(text) > 15000:
            text = text[:15000] + "\n\n[...truncated...]"
        return f"YouTube Transcript for {video_id}:\n\n{text}"
    except Exception as e:
        return f"YouTube transcript error: {e}"


# ===================================================================
# 4. File Operations (download from GAIA API + read/analyze)
# ===================================================================

def download_task_file(task_id: str, file_name: str) -> str:
    """Download a file associated with a GAIA task. Returns the local file path.
    Tries the scoring API first, then falls back to HuggingFace Hub."""
    try:
        local_path = CACHE_DIR / file_name
        if local_path.exists():
            return str(local_path)

        # Try scoring API first
        url = f"{SCORING_API}/files/{task_id}"
        resp = requests.get(url, timeout=60)
        if resp.status_code == 200:
            # Check it's not a JSON error
            content_type = resp.headers.get("content-type", "")
            if "json" not in content_type or len(resp.content) > 200:
                local_path.write_bytes(resp.content)
                return str(local_path)

        # Fallback: try HuggingFace Hub
        try:
            from huggingface_hub import hf_hub_download
            hf_token = os.getenv("HF_TOKEN", None)
            downloaded = hf_hub_download(
                repo_id="gaia-benchmark/GAIA",
                filename=f"2023/validation/{file_name}",
                repo_type="dataset",
                token=hf_token,
                local_dir=str(CACHE_DIR),
            )
            if downloaded and Path(downloaded).exists():
                # Move to expected path if needed
                src = Path(downloaded)
                if src != local_path:
                    import shutil
                    shutil.copy2(str(src), str(local_path))
                return str(local_path)
        except Exception as hf_err:
            pass  # Fall through to error

        return f"Error: Could not download file {file_name} for task {task_id}. The file may require HuggingFace authentication - set HF_TOKEN env var."
    except Exception as e:
        return f"Error downloading file: {e}"


def read_text_file(file_path: str) -> str:
    """Read the contents of a text file."""
    try:
        path = Path(file_path)
        if not path.exists():
            return f"File not found: {file_path}"
        content = path.read_text(encoding="utf-8", errors="replace")
        if len(content) > 20000:
            content = content[:20000] + "\n\n[...truncated...]"
        return content
    except Exception as e:
        return f"Error reading file: {e}"


def read_excel_file(file_path: str) -> str:
    """Read an Excel file and return its contents as text."""
    try:
        import pandas as pd
        path = Path(file_path)
        if not path.exists():
            return f"File not found: {file_path}"

        # Read all sheets
        xls = pd.ExcelFile(path)
        parts = []
        for sheet_name in xls.sheet_names:
            df = pd.read_excel(xls, sheet_name=sheet_name)
            parts.append(f"=== Sheet: {sheet_name} ===")
            parts.append(f"Shape: {df.shape}")
            parts.append(f"Columns: {list(df.columns)}")
            parts.append(df.to_string(max_rows=100))
        return "\n\n".join(parts)
    except Exception as e:
        return f"Error reading Excel file: {e}"


def encode_image_base64(file_path: str) -> str:
    """Read an image file and return base64-encoded data."""
    try:
        path = Path(file_path)
        if not path.exists():
            return f"File not found: {file_path}"
        data = path.read_bytes()
        return base64.b64encode(data).decode("utf-8")
    except Exception as e:
        return f"Error encoding image: {e}"


# ===================================================================
# 5. Audio Transcription (OpenAI Whisper)
# ===================================================================

def transcribe_audio(file_path: str) -> str:
    """Transcribe an audio file using OpenAI Whisper API."""
    try:
        from openai import OpenAI
        client = OpenAI()
        path = Path(file_path)
        if not path.exists():
            return f"File not found: {file_path}"
        with open(path, "rb") as f:
            result = client.audio.transcriptions.create(
                model="whisper-1",
                file=f,
                response_format="text",
            )
        return f"Audio Transcription:\n\n{result}"
    except Exception as e:
        return f"Audio transcription error: {e}"


# ===================================================================
# 6. Python Code Execution (sandboxed)
# ===================================================================

def execute_python_code(code: str) -> str:
    """Execute Python code and return stdout + stderr. Timeout: 30s."""
    try:
        result = subprocess.run(
            [sys.executable, "-c", code],
            capture_output=True,
            text=True,
            timeout=30,
            cwd=str(CACHE_DIR),
        )
        output = ""
        if result.stdout:
            output += f"STDOUT:\n{result.stdout}"
        if result.stderr:
            output += f"\nSTDERR:\n{result.stderr}"
        if result.returncode != 0:
            output += f"\nReturn code: {result.returncode}"
        return output.strip() or "Code executed with no output."
    except subprocess.TimeoutExpired:
        return "Error: Code execution timed out (30s limit)."
    except Exception as e:
        return f"Code execution error: {e}"


def run_python_file(file_path: str) -> str:
    """Execute a Python file and return its output."""
    try:
        path = Path(file_path)
        if not path.exists():
            return f"File not found: {file_path}"
        result = subprocess.run(
            [sys.executable, str(path)],
            capture_output=True,
            text=True,
            timeout=30,
            cwd=str(path.parent),
        )
        output = ""
        if result.stdout:
            output += f"STDOUT:\n{result.stdout}"
        if result.stderr:
            output += f"\nSTDERR:\n{result.stderr}"
        if result.returncode != 0:
            output += f"\nReturn code: {result.returncode}"
        return output.strip() or "File executed with no output."
    except subprocess.TimeoutExpired:
        return "Error: File execution timed out (30s limit)."
    except Exception as e:
        return f"File execution error: {e}"


# ===================================================================
# 7. Calculator / Math
# ===================================================================

def calculator(expression: str) -> str:
    """Evaluate a mathematical expression safely using Python eval with math module."""
    import math
    try:
        # Provide math functions in namespace
        allowed_names = {k: v for k, v in math.__dict__.items() if not k.startswith("_")}
        allowed_names["abs"] = abs
        allowed_names["round"] = round
        allowed_names["sum"] = sum
        allowed_names["min"] = min
        allowed_names["max"] = max
        allowed_names["len"] = len
        allowed_names["int"] = int
        allowed_names["float"] = float
        result = eval(expression, {"__builtins__": {}}, allowed_names)
        return str(result)
    except Exception as e:
        return f"Calculator error: {e}"


# ===================================================================
# Tool Registry for the Agent
# ===================================================================

TOOL_DEFINITIONS = [
    {
        "type": "function",
        "function": {
            "name": "tavily_search",
            "description": "Search the web using Tavily. Use for finding current information, facts, data. Returns search results with snippets.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "The search query."},
                    "max_results": {"type": "integer", "description": "Max results (default 5).", "default": 5},
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "fetch_webpage",
            "description": "Fetch and extract text content from any URL/webpage. Use when you need to read a specific page.",
            "parameters": {
                "type": "object",
                "properties": {
                    "url": {"type": "string", "description": "The URL to fetch."},
                },
                "required": ["url"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "wikipedia_search",
            "description": "Search Wikipedia and get article content. Best for factual/encyclopedic queries.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "The topic to search on Wikipedia."},
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "wikipedia_page",
            "description": "Fetch a specific Wikipedia article by its exact title.",
            "parameters": {
                "type": "object",
                "properties": {
                    "title": {"type": "string", "description": "Exact Wikipedia article title."},
                },
                "required": ["title"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "youtube_transcript",
            "description": "Get the transcript/subtitles of a YouTube video. Provide the video URL or ID.",
            "parameters": {
                "type": "object",
                "properties": {
                    "video_url_or_id": {"type": "string", "description": "YouTube video URL or video ID."},
                },
                "required": ["video_url_or_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "download_task_file",
            "description": "Download a file associated with a GAIA task from the scoring API. Returns the local file path.",
            "parameters": {
                "type": "object",
                "properties": {
                    "task_id": {"type": "string", "description": "The GAIA task ID."},
                    "file_name": {"type": "string", "description": "The file name to save as."},
                },
                "required": ["task_id", "file_name"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "read_text_file",
            "description": "Read the contents of a text file (Python, CSV, TXT, etc.).",
            "parameters": {
                "type": "object",
                "properties": {
                    "file_path": {"type": "string", "description": "Path to the file."},
                },
                "required": ["file_path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "read_excel_file",
            "description": "Read an Excel (.xlsx) file and return contents as text with column names and data.",
            "parameters": {
                "type": "object",
                "properties": {
                    "file_path": {"type": "string", "description": "Path to the Excel file."},
                },
                "required": ["file_path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "transcribe_audio",
            "description": "Transcribe an audio file (.mp3, .wav, etc.) using OpenAI Whisper. Returns the transcription text.",
            "parameters": {
                "type": "object",
                "properties": {
                    "file_path": {"type": "string", "description": "Path to the audio file."},
                },
                "required": ["file_path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "execute_python_code",
            "description": "Execute arbitrary Python code and return the output. Use for calculations, data processing, etc.",
            "parameters": {
                "type": "object",
                "properties": {
                    "code": {"type": "string", "description": "Python code to execute."},
                },
                "required": ["code"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "run_python_file",
            "description": "Execute a Python file and return its stdout/stderr output.",
            "parameters": {
                "type": "object",
                "properties": {
                    "file_path": {"type": "string", "description": "Path to the Python file."},
                },
                "required": ["file_path"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "calculator",
            "description": "Evaluate a mathematical expression. Supports standard math functions (sin, cos, sqrt, log, etc.).",
            "parameters": {
                "type": "object",
                "properties": {
                    "expression": {"type": "string", "description": "The math expression to evaluate."},
                },
                "required": ["expression"],
            },
        },
    },
]

# Map of function names to callables
TOOL_FUNCTIONS = {
    "tavily_search": lambda **kw: tavily_search(**kw),
    "fetch_webpage": lambda **kw: fetch_webpage(**kw),
    "wikipedia_search": lambda **kw: wikipedia_search(**kw),
    "wikipedia_page": lambda **kw: wikipedia_page(**kw),
    "youtube_transcript": lambda **kw: youtube_transcript(**kw),
    "download_task_file": lambda **kw: download_task_file(**kw),
    "read_text_file": lambda **kw: read_text_file(**kw),
    "read_excel_file": lambda **kw: read_excel_file(**kw),
    "transcribe_audio": lambda **kw: transcribe_audio(**kw),
    "execute_python_code": lambda **kw: execute_python_code(**kw),
    "run_python_file": lambda **kw: run_python_file(**kw),
    "calculator": lambda **kw: calculator(**kw),
}
