# GAIA Agent — HuggingFace Agents Course Unit 4

A production-grade ReAct agent built for the **GAIA benchmark** (Level 1 questions).
Uses **GPT-4o** with tool calling for multi-step reasoning.

## Architecture

```
┌─────────────────────────────────────────────────┐
│              GAIA Agent (ReAct Loop)             │
│  GPT-4o with system prompt + tool calling        │
├─────────────────────────────────────────────────┤
│                    TOOLS                         │
│  ┌──────────────┐  ┌────────────────────┐       │
│  │ Tavily Search │  │ Wikipedia Search   │       │
│  └──────────────┘  └────────────────────┘       │
│  ┌──────────────┐  ┌────────────────────┐       │
│  │ Web Fetcher  │  │ YouTube Transcript │       │
│  └──────────────┘  └────────────────────┘       │
│  ┌──────────────┐  ┌────────────────────┐       │
│  │ Whisper Audio│  │ GPT-4o Vision      │       │
│  └──────────────┘  └────────────────────┘       │
│  ┌──────────────┐  ┌────────────────────┐       │
│  │ Python Exec  │  │ Excel Reader       │       │
│  └──────────────┘  └────────────────────┘       │
│  ┌──────────────┐  ┌────────────────────┐       │
│  │ Calculator   │  │ File Download      │       │
│  └──────────────┘  └────────────────────┘       │
└─────────────────────────────────────────────────┘
```

## Setup

```bash
# 1. Create virtual environment
python3 -m venv .venv
source .venv/bin/activate

# 2. Install dependencies
pip install -r requirements.txt

# 3. Configure API keys
cp .env.example .env
# Edit .env with your keys:
#   OPENAI_API_KEY=sk-...      (required)
#   TAVILY_API_KEY=tvly-...    (required, free at tavily.com)
#   HF_USERNAME=your-username  (for submission)
```

## Usage

### Test a single random question
```bash
python main.py random
```

### Run a specific question by task ID
```bash
python main.py task --task-id "8e867cd7-cff9-4e6c-867a-ff5ddc2550be"
```

### Run all 20 questions
```bash
python main.py all
```

### Run all + submit to leaderboard
```bash
python main.py all --submit --username "your-hf-username"
```

### Test tool connectivity
```bash
python main.py test-tools
```

### Gradio UI (for HuggingFace Spaces)
```bash
python app.py
```

## Tools Available

| Tool | Use Case |
|------|----------|
| `tavily_search` | Web search for current information |
| `fetch_webpage` | Read content from any URL |
| `wikipedia_search` | Search Wikipedia articles |
| `wikipedia_page` | Fetch specific Wikipedia article |
| `youtube_transcript` | Get YouTube video subtitles |
| `download_task_file` | Download GAIA task files |
| `read_text_file` | Read .py, .txt, .csv files |
| `read_excel_file` | Parse .xlsx spreadsheets |
| `transcribe_audio` | Whisper API for .mp3/.wav |
| `execute_python_code` | Run arbitrary Python code |
| `run_python_file` | Execute a .py file |
| `calculator` | Evaluate math expressions |

## Question Types Handled

- **Web research** — Sports stats, historical facts, academic papers
- **Wikipedia** — Discographies, biographies, encyclopedic data
- **YouTube** — Video transcript analysis
- **Audio** — Pie recipes, homework instructions (.mp3)
- **Images** — Chess positions, diagrams (.png) via GPT-4o Vision
- **Code** — Python file execution and output analysis
- **Excel** — Sales data analysis (.xlsx)
- **Logic/Math** — Set theory, text reversal, categorization
