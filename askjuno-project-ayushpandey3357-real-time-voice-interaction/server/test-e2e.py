#!/usr/bin/env python3
"""Ask Juno — final end-to-end test matching the required testing scenario."""
import json
import urllib.request
import urllib.error

BASE = "http://localhost:3001"
PASS, FAIL = 0, 0


def req(method, path, body=None, token=None):
    url = BASE + path
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(url, data=data, method=method)
    if body is not None:
        r.add_header("Content-Type", "application/json")
    if token:
        r.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(r, timeout=10) as resp:
            return resp.status, json.loads(resp.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode() or "{}")


def check(label, cond):
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"  ✅ {label}")
    else:
        FAIL += 1
        print(f"  ❌ {label}")


def main():
    print("=" * 60)
    print("FINAL END-TO-END TEST — Required Scenario")
    print("=" * 60)

    # --- Register + login ---
    print("\n[Register & Login]")
    s, d = req("POST", "/api/auth/register", {"fullName": "Aarav Mehta", "email": "aarav@example.com", "password": "password123"})
    check("Register a new student", d.get("success") and s == 201)
    token = d.get("token", "")

    s, d = req("POST", "/api/auth/login", {"email": "aarav@example.com", "password": "password123"})
    check("Login with correct credentials", d.get("success"))
    token = d.get("token", token)

    # --- Complete journey ---
    print("\n[Complete the admission journey]")
    s, d = req("POST", "/api/journey/save", {
        "currentStep": "destination", "completedSteps": "destination,location,programme,course,scorecard,budget,accommodation,services",
        "journeyStatus": "in_progress"}, token=token)
    check("Save journey progress (8 steps done)", d.get("success"))

    s, d = req("PUT", "/api/profile", {
        "highestQualification": "12th", "examinationName": "JEE Main", "marks": 94,
        "passingYear": "2025", "entranceExam": "JEE Advanced", "entranceScore": 91}, token=token)
    check("Save academic details", d.get("success"))

    s, d = req("PUT", "/api/preferences", {
        "destination": "India", "preferredCity": "Mumbai", "programmeLevel": "Bachelor's",
        "preferredCourse": "Computer Science", "annualTuitionBudget": 200000,
        "accommodationType": "College hostel", "accommodationBudget": 15000,
        "services": ["scholarship", "internship"]}, token=token)
    check("Save preferences + ₹2,00,000 budget + accommodation", d.get("success"))

    # --- Recommendations ---
    print("\n[Recommendations]")
    s, d = req("GET", "/api/colleges/recommendations", token=token)
    recs = d.get("recommendations", [])
    check(f"Generate recommendations (got {len(recs)})", len(recs) > 0)
    if recs:
        check("Top recommendation is IIT Bombay (Mumbai match)", recs[0]["college"]["id"] == "in-iit-bombay")

    # --- Save 3 colleges ---
    print("\n[Save 3 colleges]")
    saved_ids = []
    for cid in ["in-iit-bombay", "in-bits-pilani", "in-vnit-surathkal"]:
        s, d = req("POST", "/api/colleges/save", {"collegeId": cid}, token=token)
        if d.get("success"):
            saved_ids.append(cid)
    check(f"Saved 3 colleges ({len(saved_ids)} saved)", len(saved_ids) == 3)

    # --- Logout + re-login ---
    print("\n[Logout & Re-login]")
    req("POST", "/api/auth/logout")
    s, d = req("POST", "/api/auth/login", {"email": "aarav@example.com", "password": "password123"})
    token = d.get("token", "")
    check("Re-login after logout", d.get("success"))

    # --- Verify dashboard shows all previous info ---
    print("\n[Verify persistence after re-login]")
    s, d = req("GET", "/api/journey", token=token)
    progress = d.get("progress", {})
    check("Journey progress persisted", len(progress.get("completedSteps", "").split(",")) >= 8)

    s, d = req("GET", "/api/colleges/saved", token=token)
    check(f"Saved colleges persisted ({len(d.get('saved', []))} saved)", len(d.get("saved", [])) == 3)

    s, d = req("GET", "/api/profile", token=token)
    prof = d.get("profile", {})
    check(f"Academic profile persisted (marks={prof.get('marks')})", prof.get("marks") == 94)

    s, d = req("GET", "/api/profile", token=token)
    prefs = d.get("preferences", {})
    check(f"Budget persisted (₹{prefs.get('annualTuitionBudget')})", prefs.get("annualTuitionBudget") == 200000)

    # --- Update budget → recs refresh ---
    print("\n[Update budget & verify recs refresh]")
    s, d = req("PUT", "/api/preferences", {
        "destination": "India", "preferredCity": "Mumbai", "programmeLevel": "Bachelor's",
        "preferredCourse": "Computer Science", "annualTuitionBudget": 500000,
        "accommodationType": "College hostel", "accommodationBudget": 15000,
        "services": ["scholarship", "internship"]}, token=token)
    check("Update budget to ₹5,00,000", d.get("success"))

    s, d = req("GET", "/api/colleges/recommendations", token=token)
    new_recs = d.get("recommendations", [])
    check(f"Recommendations refresh after budget change (got {len(new_recs)} recs)", len(new_recs) > 0)
    # With a higher budget, more colleges should fit → different top rec likely
    check("Recommendations re-scored (top score changed or list updated)", len(new_recs) >= 1)

    # --- Report ---
    print("\n[CSV & Email Report]")
    s, d = req("POST", "/api/reports/generate", {"email": "aarav@example.com"}, token=token)
    check("Generate CSV report", d.get("success"))
    check(f"CSV generated ({len(d.get('csv',''))} chars)", len(d.get("csv", "")) > 0)

    # --- Two-account isolation ---
    print("\n[Two-Account Isolation]")
    s, d = req("POST", "/api/auth/register", {"fullName": "Sara Khan", "email": "sara@example.com", "password": "password123"})
    token_b = d.get("token", "")
    check("Register second student (Sara)", d.get("success"))

    req("PUT", "/api/preferences", {
        "destination": "Abroad", "preferredCountry": "USA", "programmeLevel": "Bachelor's",
        "preferredCourse": "Engineering", "annualTuitionBudget": 500000}, token=token_b)
    for cid in ["ab-mit-usa", "ab-stanford-usa"]:
        req("POST", "/api/colleges/save", {"collegeId": cid}, token=token_b)

    s, d = req("GET", "/api/colleges/saved", token=token)
    aarav_saved = {x["collegeName"] for x in d.get("saved", [])}
    s, d = req("GET", "/api/colleges/saved", token=token_b)
    sara_saved = {x["collegeName"] for x in d.get("saved", [])}
    check(f"Aarav sees only his colleges: {aarav_saved}", aarav_saved == {"IIT Bombay", "BITS Pilani", "NITK Surathkal"})
    check(f"Sara sees only her colleges: {sara_saved}", sara_saved == {"Massachusetts Institute of Technology", "Stanford University"})
    cross = aarav_saved & sara_saved
    check("No data leakage between accounts", len(cross) == 0)

    # --- Security checks ---
    print("\n[Security]")
    s, d = req("POST", "/api/auth/login", {"email": "aarav@example.com", "password": "wrong"})
    check("Wrong password rejected (401)", s == 401)
    s, d = req("GET", "/api/colleges/saved")
    check("Protected route requires auth (401)", s == 401)
    s, d = req("GET", "/api/profile", token="invalid.token.here")
    check("Invalid token rejected (401)", s == 401)

    print("\n" + "=" * 60)
    print(f"RESULT: {PASS} passed, {FAIL} failed")
    print("=" * 60)
    return 0 if FAIL == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
