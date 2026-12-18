"""
GAIA Agent - Core Agent Module
ReAct-style agent using OpenAI GPT-4o with tool calling for GAIA benchmark.
Supports text, image (vision), audio (whisper), code execution, and web search.
"""

import json
import os
import time
from pathlib import Path
from typing import Any, Optional

from openai import OpenAI

from tools import (
    TOOL_DEFINITIONS,
    TOOL_FUNCTIONS,
    download_task_file,
    encode_image_base64,
)

# ---------------------------------------------------------------------------
# System Prompt – critical for GAIA exact-match scoring
# ---------------------------------------------------------------------------

SYSTEM_PROMPT = """You are an expert research assistant designed to answer questions accurately and concisely.
Your answers are scored using EXACT MATCH, so precision is critical.

## Core Rules:
1. **Answer Format**: Provide ONLY the final answer with no extra text, explanation, or preamble.
   - If asked for a number, return just the number (e.g., "3" not "The answer is 3")
   - If asked for a name, return just the name (e.g., "Smith" not "The surname is Smith")
   - If asked for a list, return comma-separated values exactly as requested
   - If asked for a specific format (e.g., IOC code, algebraic notation), use that exact format
   - Do NOT include "FINAL ANSWER" or any prefix in your answer

2. **Research Thoroughly**: Use the tools available to find accurate information. Do not guess.
   - Search the web when you need current or specific information
   - Check Wikipedia for encyclopedic facts
   - Download and analyze files when they are provided
   - Execute code to verify calculations

3. **Multi-step Reasoning**: Break complex questions into steps:
   - First understand what is being asked
   - Identify what information you need
   - Use tools to gather that information
   - Verify your answer before responding

4. **File Handling**:
   - If a task has an associated file, download it first using download_task_file
   - For .py files: read the code AND execute it to get the output
   - For .xlsx files: use read_excel_file to examine the data
   - For .mp3 files: use transcribe_audio to get text
   - For .png/.jpg files: these will be provided as images in the conversation

5. **Special Cases**:
   - Reversed text: reverse it character by character to read it
   - Math/logic puzzles: work through them step by step   
   - Wikipedia questions: use the wikipedia_search or wikipedia_page tools
   - YouTube videos: use youtube_transcript to get subtitles
   - For questions about specific dates/years, search for the most specific information

6. **Verification**: Before giving your final answer, double-check:
   - Does it match the requested format exactly?
   - Is it the right level of specificity?
   - Have you removed all extra text/explanation?

Remember: Your answer will be compared using EXACT STRING MATCH. Be precise."""


class GAIAAgent:
    """ReAct agent for GAIA benchmark using OpenAI GPT-4o with tool calling."""

    def __init__(
        self,
        model: str = "gpt-4o",
        max_iterations: int = 15,
        verbose: bool = True,
    ):
        self.client = OpenAI()
        self.model = model
        self.max_iterations = max_iterations
        self.verbose = verbose

    def _log(self, msg: str):
        if self.verbose:
            print(f"  [Agent] {msg}")

    def _build_user_message(
        self,
        question: str,
        task_id: str | None = None,
        file_name: str | None = None,
        image_base64: str | None = None,
    ) -> list[dict]:
        """Build the user message content, optionally including an image."""
        parts = []

        # Include file context hints
        context_note = ""
        if file_name:
            ext = Path(file_name).suffix.lower()
            context_note = f"\n\n[This question has an associated file: {file_name} (task_id: {task_id})]"
            if ext in (".py", ".txt", ".csv"):
                context_note += "\nYou should download this file and read/execute it."
            elif ext == ".xlsx":
                context_note += "\nYou should download this file and read it with read_excel_file."
            elif ext in (".mp3", ".wav"):
                context_note += "\nYou should download this file and transcribe it with transcribe_audio."
            elif ext in (".png", ".jpg", ".jpeg"):
                context_note += "\nThe image has been provided below for your analysis."

        if image_base64:
            parts.append({
                "type": "text",
                "text": question + context_note,
            })
            parts.append({
                "type": "image_url",
                "image_url": {
                    "url": f"data:image/png;base64,{image_base64}",
                    "detail": "high",
                },
            })
        else:
            parts.append({
                "type": "text",
                "text": question + context_note,
            })

        return parts

    def __call__(
        self,
        question: str,
        task_id: str | None = None,
        file_name: str | None = None,
    ) -> str:
        """Run the agent on a question and return the answer string."""
        self._log(f"Question: {question[:100]}...")
        if file_name:
            self._log(f"Associated file: {file_name}")

        # --- Handle image files: download + encode for vision ---
        image_base64 = None
        if file_name:
            ext = Path(file_name).suffix.lower()
            if ext in (".png", ".jpg", ".jpeg", ".gif", ".webp"):
                self._log("Downloading image for vision analysis...")
                local_path = download_task_file(task_id, file_name)
                if not local_path.startswith("Error"):
                    image_base64 = encode_image_base64(local_path)
                    self._log(f"Image encoded: {len(image_base64)} chars")

        # --- Build initial messages ---
        messages = [
            {"role": "system", "content": SYSTEM_PROMPT},
            {
                "role": "user",
                "content": self._build_user_message(
                    question, task_id, file_name, image_base64
                ),
            },
        ]

        # --- ReAct Loop with Tool Calling ---
        for iteration in range(self.max_iterations):
            self._log(f"--- Iteration {iteration + 1}/{self.max_iterations} ---")

            try:
                response = self.client.chat.completions.create(
                    model=self.model,
                    messages=messages,
                    tools=TOOL_DEFINITIONS,
                    tool_choice="auto",
                    temperature=0,
                    max_tokens=4096,
                )
            except Exception as e:
                self._log(f"API error: {e}")
                # Retry once after a short delay
                time.sleep(2)
                try:
                    response = self.client.chat.completions.create(
                        model=self.model,
                        messages=messages,
                        tools=TOOL_DEFINITIONS,
                        tool_choice="auto",
                        temperature=0,
                        max_tokens=4096,
                    )
                except Exception as e2:
                    self._log(f"API retry failed: {e2}")
                    return f"ERROR: {e2}"

            msg = response.choices[0].message

            # If the model wants to call tools
            if msg.tool_calls:
                # Add assistant message with tool calls
                messages.append(msg)

                for tool_call in msg.tool_calls:
                    fn_name = tool_call.function.name
                    try:
                        fn_args = json.loads(tool_call.function.arguments)
                    except json.JSONDecodeError:
                        fn_args = {}

                    self._log(f"Tool call: {fn_name}({json.dumps(fn_args)[:200]})")

                    # Execute the tool
                    if fn_name in TOOL_FUNCTIONS:
                        try:
                            result = TOOL_FUNCTIONS[fn_name](**fn_args)
                        except Exception as e:
                            result = f"Tool execution error: {e}"
                    else:
                        result = f"Unknown tool: {fn_name}"

                    self._log(f"Tool result: {str(result)[:300]}...")

                    messages.append({
                        "role": "tool",
                        "tool_call_id": tool_call.id,
                        "content": str(result),
                    })
            else:
                # No tool calls – the model is giving its final answer
                answer = msg.content.strip() if msg.content else ""
                self._log(f"Final answer: {answer}")
                return answer

        # If we exhausted iterations, ask for final answer without tools
        self._log("Max iterations reached, forcing final answer...")
        messages.append({
            "role": "user",
            "content": "You have used all available tool calls. Based on all the information gathered, provide your final answer now. Remember: return ONLY the answer, no extra text.",
        })
        try:
            response = self.client.chat.completions.create(
                model=self.model,
                messages=messages,
                temperature=0,
                max_tokens=512,
            )
            answer = response.choices[0].message.content.strip()
            self._log(f"Forced final answer: {answer}")
            return answer
        except Exception as e:
            return f"ERROR: {e}"
