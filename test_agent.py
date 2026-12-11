from dotenv import load_dotenv
from google import genai

load_dotenv()

client = genai.Client()

interaction = client.interactions.create(
    model="gemini-3.5-flash-lite",
    system_instruction=(
        "You are a construction compliance and safety assistant. "
        "Return structured steps, required checks, and verification points. "
        "State clearly when a detail is not in the provided context or requires official sign-off."
    ),
    input="Give a short pre-lift safety check for a heavy crane pick.",
)

print(interaction.output_text)