"""Writes script.md from the edit, so its timecodes always match the video."""
import json

action = {
    "s1": "Market page for H100. The range changes to 7 days, then back to 30. Zoom to the price and chart.",
    "s2": "The pointer reads past prices off the chart. Cut to the Protocol page and zoom to its list of what Obsura keeps private. Callout: \"On most chains, anyone sees this\".",
    "s3": "Trade page. Long is chosen, 1000 GPU hours and $600 are typed, and the order preview updates.",
    "s4": "Review order is clicked. Zoom to the encrypted list, then scroll to the public list.",
    "s5": "Encrypt and place is clicked. The wait is cut. The Portfolio lists the new position with sealed values, then its page opens.",
    "s6": "Decrypt position is clicked. The wait is cut. The sealed dots become the real figures. Silence, then zoom to the position and to the margin.",
    "s7": "The same position from a second wallet: public card, encrypted card, then a decryption request that is refused.",
    "s8": "Close position is clicked and confirmed. The position is marked closed, and its decrypted result and payout are shown.",
    "s9": "H200, B200, A100, AI tokens and US electricity are opened in turn. Each is labelled Simulated.",
    "s10": "A terminal reads the order from a public BNB testnet node and prints its status and encrypted fields. Cut to Sourcify's exact match for the contract.",
    "s11": "Back to the finished trade and its result. A closing panel shows the name, the line and obsura-finance.pages.dev.",
}


def clock(t):
    return f"{int(t // 60)}:{t % 60:04.1f}"


text = {s["id"]: s["text"] for s in json.load(open("scenes.json"))}
rows = ["# Demo script", "", "| Time | Voiceover | On screen |", "| --- | --- | --- |"]
for s in json.load(open("public/timeline.json")):
    rows.append(f"| {clock(s['at'])} to {clock(s['at'] + s['dur'])} | {text[s['id']]} | {action[s['id']]} |")
open("script.md", "w").write("\n".join(rows) + "\n")
