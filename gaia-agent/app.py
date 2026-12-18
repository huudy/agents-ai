"""
GAIA Agent - Gradio App for HuggingFace Spaces Deployment
This is the app.py that can be deployed to HuggingFace Spaces.
"""

import os
import json
import time

import gradio as gr
import pandas as pd
import requests

from agent import GAIAAgent

# --- Constants ---
DEFAULT_API_URL = "https://agents-course-unit4-scoring.hf.space"


def run_and_submit_all(profile: gr.OAuthProfile | None):
    """
    Fetches all questions, runs the GAIAAgent on them, submits all answers,
    and displays the results.
    """
    space_id = os.getenv("SPACE_ID")

    if profile:
        username = f"{profile.username}"
        print(f"User logged in: {username}")
    else:
        print("User not logged in.")
        return "Please Login to Hugging Face with the button.", None

    api_url = DEFAULT_API_URL
    questions_url = f"{api_url}/questions"
    submit_url = f"{api_url}/submit"

    # 1. Instantiate Agent
    try:
        agent = GAIAAgent(model="gpt-4o", max_iterations=15, verbose=True)
    except Exception as e:
        print(f"Error instantiating agent: {e}")
        return f"Error initializing agent: {e}", None

    agent_code = f"https://huggingface.co/spaces/{space_id}/tree/main"
    print(f"Agent code URL: {agent_code}")

    # 2. Fetch Questions
    print(f"Fetching questions from: {questions_url}")
    try:
        response = requests.get(questions_url, timeout=15)
        response.raise_for_status()
        questions_data = response.json()
        if not questions_data:
            return "Fetched questions list is empty.", None
        print(f"Fetched {len(questions_data)} questions.")
    except Exception as e:
        return f"Error fetching questions: {e}", None

    # 3. Run Agent on all questions
    results_log = []
    answers_payload = []
    print(f"Running agent on {len(questions_data)} questions...")

    for i, item in enumerate(questions_data):
        task_id = item.get("task_id")
        question_text = item.get("question")
        file_name = item.get("file_name", "")

        if not task_id or question_text is None:
            continue

        print(f"\n[{i+1}/{len(questions_data)}] Task: {task_id[:8]}...")
        start = time.time()

        try:
            submitted_answer = agent(
                question=question_text,
                task_id=task_id,
                file_name=file_name if file_name else None,
            )
            elapsed = time.time() - start
            answers_payload.append({
                "task_id": task_id,
                "submitted_answer": submitted_answer,
            })
            results_log.append({
                "Task ID": task_id,
                "Question": question_text[:100],
                "Answer": submitted_answer,
                "Time (s)": f"{elapsed:.1f}",
            })
            print(f"  Answer: {submitted_answer[:100]}")
        except Exception as e:
            elapsed = time.time() - start
            print(f"  Error: {e}")
            results_log.append({
                "Task ID": task_id,
                "Question": question_text[:100],
                "Answer": f"ERROR: {e}",
                "Time (s)": f"{elapsed:.1f}",
            })

    if not answers_payload:
        return "Agent did not produce any answers.", pd.DataFrame(results_log)

    # 4. Submit
    submission_data = {
        "username": username.strip(),
        "agent_code": agent_code,
        "answers": answers_payload,
    }
    print(f"\nSubmitting {len(answers_payload)} answers for user '{username}'...")

    try:
        response = requests.post(submit_url, json=submission_data, timeout=120)
        response.raise_for_status()
        result_data = response.json()
        final_status = (
            f"Submission Successful!\n"
            f"User: {result_data.get('username')}\n"
            f"Overall Score: {result_data.get('score', 'N/A')}% "
            f"({result_data.get('correct_count', '?')}/{result_data.get('total_attempted', '?')} correct)\n"
            f"Message: {result_data.get('message', 'No message received.')}"
        )
        print(final_status)
        return final_status, pd.DataFrame(results_log)
    except requests.exceptions.HTTPError as e:
        error_detail = f"Server responded with status {e.response.status_code}."
        try:
            error_json = e.response.json()
            error_detail += f" Detail: {error_json.get('detail', e.response.text)}"
        except Exception:
            error_detail += f" Response: {e.response.text[:500]}"
        return f"Submission Failed: {error_detail}", pd.DataFrame(results_log)
    except Exception as e:
        return f"Submission Failed: {e}", pd.DataFrame(results_log)


# --- Gradio Interface ---
with gr.Blocks() as demo:
    gr.Markdown("# GAIA Agent Evaluation Runner")
    gr.Markdown(
        """
        **Instructions:**

        1. Log in to your Hugging Face account using the button below.
        2. Click 'Run Evaluation & Submit All Answers' to fetch questions, run your agent, submit answers, and see the score.

        ---
        **Note:** This runs a GPT-4o powered ReAct agent with web search (Tavily), 
        Wikipedia, YouTube transcripts, audio transcription (Whisper), image analysis (Vision), 
        Python code execution, and Excel file reading.
        Processing all 20 questions takes several minutes.
        """
    )

    gr.LoginButton()
    run_button = gr.Button("Run Evaluation & Submit All Answers")
    status_output = gr.Textbox(label="Run Status / Submission Result", lines=5, interactive=False)
    results_table = gr.DataFrame(label="Questions and Agent Answers", wrap=True)

    run_button.click(
        fn=run_and_submit_all,
        outputs=[status_output, results_table],
    )

if __name__ == "__main__":
    print("\n" + "-" * 30 + " App Starting " + "-" * 30)
    space_host = os.getenv("SPACE_HOST")
    space_id = os.getenv("SPACE_ID")
    if space_host:
        print(f"SPACE_HOST: {space_host}")
    if space_id:
        print(f"SPACE_ID: {space_id}")
    print("-" * 74 + "\n")
    demo.launch(debug=True, share=False)
