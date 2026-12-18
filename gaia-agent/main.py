"""
GAIA Agent - Main Runner
Fetches questions from the GAIA scoring API, runs the agent on each, and submits answers.
Can also run on individual questions for testing.
"""

import argparse
import json
import os
import sys
import time
from pathlib import Path

import requests
from dotenv import load_dotenv

# Load environment from .env in the script directory or parent
load_dotenv(Path(__file__).parent / ".env")
load_dotenv(Path(__file__).parent.parent / ".env")

from agent import GAIAAgent

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------
SCORING_API = "https://agents-course-unit4-scoring.hf.space"


def fetch_all_questions() -> list[dict]:
    """Fetch all questions from the scoring API."""
    resp = requests.get(f"{SCORING_API}/questions", timeout=30)
    resp.raise_for_status()
    return resp.json()


def fetch_random_question() -> dict:
    """Fetch a single random question."""
    resp = requests.get(f"{SCORING_API}/random-question", timeout=15)
    resp.raise_for_status()
    return resp.json()


def submit_answers(
    username: str,
    agent_code: str,
    answers: list[dict],
) -> dict:
    """Submit answers to the scoring API and return the score response."""
    payload = {
        "username": username,
        "agent_code": agent_code,
        "answers": answers,
    }
    resp = requests.post(f"{SCORING_API}/submit", json=payload, timeout=120)
    resp.raise_for_status()
    return resp.json()


def run_single_question(agent: GAIAAgent, question_data: dict) -> dict:
    """Run the agent on a single question and return the result."""
    task_id = question_data["task_id"]
    question = question_data["question"]
    file_name = question_data.get("file_name", "")

    print(f"\n{'='*80}")
    print(f"Task ID: {task_id}")
    print(f"Question: {question[:150]}...")
    if file_name:
        print(f"File: {file_name}")
    print(f"{'='*80}")

    start = time.time()
    try:
        answer = agent(
            question=question,
            task_id=task_id,
            file_name=file_name if file_name else None,
        )
    except Exception as e:
        answer = f"ERROR: {e}"
        print(f"  Agent error: {e}")

    elapsed = time.time() - start
    print(f"\n  Answer: {answer}")
    print(f"  Time: {elapsed:.1f}s")

    return {
        "task_id": task_id,
        "question": question,
        "submitted_answer": answer,
        "elapsed": elapsed,
    }


def run_all(
    agent: GAIAAgent,
    username: str | None = None,
    agent_code: str | None = None,
    submit: bool = False,
    save_results: bool = True,
) -> list[dict]:
    """Run the agent on all questions, optionally submit."""
    questions = fetch_all_questions()
    print(f"\nFetched {len(questions)} questions from GAIA API.\n")

    results = []
    for i, q in enumerate(questions):
        print(f"\n[{i+1}/{len(questions)}]", end="")
        result = run_single_question(agent, q)
        results.append(result)

    # Save results locally
    if save_results:
        out_path = Path(__file__).parent / "results.json"
        with open(out_path, "w") as f:
            json.dump(results, f, indent=2)
        print(f"\nResults saved to {out_path}")

    # Summary
    print(f"\n{'='*80}")
    print("RESULTS SUMMARY")
    print(f"{'='*80}")
    errors = sum(1 for r in results if r["submitted_answer"].startswith("ERROR"))
    print(f"Total: {len(results)}, Errors: {errors}, Answered: {len(results) - errors}")
    total_time = sum(r["elapsed"] for r in results)
    print(f"Total time: {total_time:.1f}s, Avg: {total_time/len(results):.1f}s per question")

    for r in results:
        status = "ERR" if r["submitted_answer"].startswith("ERROR") else "OK"
        print(f"  [{status}] {r['task_id'][:8]}... => {r['submitted_answer'][:80]}")

    # Submit if requested
    if submit:
        if not username:
            username = os.getenv("HF_USERNAME", "")
        if not username:
            print("\nERROR: No username provided. Set HF_USERNAME or use --username.")
            return results
        if not agent_code:
            space_id = os.getenv("SPACE_ID", "")
            if space_id:
                agent_code = f"https://huggingface.co/spaces/{space_id}/tree/main"
            else:
                agent_code = "https://github.com/local-agent"

        answers_payload = [
            {"task_id": r["task_id"], "submitted_answer": r["submitted_answer"]}
            for r in results
            if not r["submitted_answer"].startswith("ERROR")
        ]

        print(f"\nSubmitting {len(answers_payload)} answers for user '{username}'...")
        try:
            score_result = submit_answers(username, agent_code, answers_payload)
            print(f"\n{'='*80}")
            print("SUBMISSION RESULT")
            print(f"{'='*80}")
            print(f"  Username: {score_result.get('username')}")
            print(f"  Score: {score_result.get('score', 'N/A')}%")
            print(f"  Correct: {score_result.get('correct_count', '?')}/{score_result.get('total_attempted', '?')}")
            print(f"  Message: {score_result.get('message', 'N/A')}")
        except Exception as e:
            print(f"\nSubmission error: {e}")

    return results


def run_one_random(agent: GAIAAgent):
    """Run the agent on a single random question (for testing)."""
    q = fetch_random_question()
    result = run_single_question(agent, q)
    return result


def run_specific(agent: GAIAAgent, task_id: str):
    """Run on a specific question by task_id."""
    questions = fetch_all_questions()
    match = [q for q in questions if q["task_id"] == task_id]
    if not match:
        print(f"Task ID not found: {task_id}")
        return None
    return run_single_question(agent, match[0])


def main():
    parser = argparse.ArgumentParser(description="GAIA Agent Runner")
    parser.add_argument(
        "mode",
        choices=["all", "random", "task", "test-tools"],
        default="random",
        nargs="?",
        help="Mode: 'all' runs all questions, 'random' runs one random, 'task' runs a specific task",
    )
    parser.add_argument("--task-id", help="Task ID for 'task' mode")
    parser.add_argument("--submit", action="store_true", help="Submit answers to leaderboard")
    parser.add_argument("--username", help="HuggingFace username for submission")
    parser.add_argument("--agent-code", help="URL to your agent code for submission")
    parser.add_argument("--model", default="gpt-4o", help="OpenAI model to use (default: gpt-4o)")
    parser.add_argument("--max-iterations", type=int, default=15, help="Max tool-call iterations per question")
    parser.add_argument("--quiet", action="store_true", help="Reduce verbosity")
    args = parser.parse_args()

    # Validate env
    if not os.getenv("OPENAI_API_KEY"):
        print("ERROR: OPENAI_API_KEY not set. Create a .env file or set the env variable.")
        sys.exit(1)

    agent = GAIAAgent(
        model=args.model,
        max_iterations=args.max_iterations,
        verbose=not args.quiet,
    )

    if args.mode == "all":
        run_all(
            agent,
            username=args.username,
            agent_code=args.agent_code,
            submit=args.submit,
        )
    elif args.mode == "random":
        run_one_random(agent)
    elif args.mode == "task":
        if not args.task_id:
            print("ERROR: --task-id required for 'task' mode")
            sys.exit(1)
        run_specific(agent, args.task_id)
    elif args.mode == "test-tools":
        test_tools()


def test_tools():
    """Quick test of all tools to verify they work."""
    from tools import (
        tavily_search,
        fetch_webpage,
        wikipedia_search,
        calculator,
        execute_python_code,
    )

    print("Testing tools...\n")

    print("1. Tavily Search:")
    result = tavily_search("What is the capital of France?", max_results=2)
    print(f"   {result[:200]}...\n")

    print("2. Wikipedia Search:")
    result = wikipedia_search("Mercedes Sosa discography")
    print(f"   {result[:200]}...\n")

    print("3. Calculator:")
    result = calculator("2**10 + 3*7")
    print(f"   {result}\n")

    print("4. Python Execution:")
    result = execute_python_code("print(sum(range(1, 11)))")
    print(f"   {result}\n")

    print("5. Webpage Fetch:")
    result = fetch_webpage("https://en.wikipedia.org/wiki/GAIA_benchmark")
    print(f"   {result[:200]}...\n")

    print("All tool tests completed!")


if __name__ == "__main__":
    main()
