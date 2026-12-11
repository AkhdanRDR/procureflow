from app.llm_client import LLMClient
from app.llm_cache import PostgresCache

with PostgresCache() as cache:
    with LLMClient(cache=cache) as client:
        result1 = client.complete("Jelaskan apa itu AI Agent dalam satu kalimat.")

        print("Percobaan pertama:")
        print(result1.text)
        print("Cached:", result1.cached)

        result2 = client.complete("Jelaskan apa itu AI Agent dalam satu kalimat.")

        print("\nPercobaan kedua:")
        print(result2.text)
        print("Cached:", result2.cached)