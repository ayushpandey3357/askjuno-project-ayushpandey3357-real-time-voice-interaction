#!/usr/bin/env python3
"""Ask Juno — guest-first onboarding flow tests (Scenarios A–D)."""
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


def complete_guest_journey(session_id, name, email, phone=""):
    """Simulate a guest completing the full assessment."""
    profile = {
        "studentName": name, "studentEmail": email, "phone": phone,
        "destination": "India", "level": "Bachelor's", "course": "Computer Science",
        "budget": 200000, "totalBudget": 1000000, "hostelBudget": 15000,
        "accommodation": "College hostel", "services": ["scholarship", "internship"],
        "needsScholarship": True, "marks": 94, "examName": "JEE Main",
        "passingYear": "2025", "entranceScore": 91,
    }
    payload = {
        "sessionId": session_id,
        "profile": profile,
        "savedCollegeIds": "in-iit-bombay,in-bits-pilani,in-vnit-surathkal",
        "comparedCollegeIds": "in-iit-bombay,in-bits-pilani,in-vnit-surathkal",
        "recommendationIds": "in-iit-bombay,in-bits-pilani",
        "progress": {"currentStep": "colleges", "completedSteps": "destination,location,programme,course,scorecard,budget,accommodation,services"},
    }
    s, d = req("PUT", "/api/guest/session", payload)
    return s, d


def main():
    print("=" * 60)
    print("GUEST-FIRST ONBOARDING FLOW — Scenarios A–D")
    print("=" * 60)

    # ===================== Scenario A: New Student =====================
    print("\n[Scenario A: New Student]")
    s, d = req("POST", "/api/guest/session")
    check("A1. Create guest session (no signup required)", s == 201 and d.get("success") and d.get("sessionId"))
    guest_id = d["sessionId"]
    check("A1b. Session has expiration policy", bool(d.get("expiresAt")))

    s, d = complete_guest_journey(guest_id, "Rohan Verma", "rohan@example.com", "+919876543210")
    check("A2. Complete guest journey (all details collected)", d.get("success"))
    session = d.get("session", {})
    check("A2b. Guest details stored (name, email, phone)", session.get("fullName") == "Rohan Verma" and session.get("email") == "rohan@example.com" and session.get("phone") == "+919876543210")
    check("A2c. Academic details stored (marks=94)", session.get("marks") == 94)
    check("A2d. Preferences stored (budget=200000)", session.get("annualTuitionBudget") == 200000)
    check("A2e. Saved colleges stored (3)", len(session.get("savedCollegeIds", "").split(",")) == 3)

    s, d = req("GET", "/api/guest/session?id=" + guest_id)
    check("A3. Retrieve guest session (guest progress persists)", d.get("success") and d.get("session", {}).get("fullName") == "Rohan Verma")

    # Signup (migrate guest → user)
    s, d = req("POST", "/api/guest/signup", {"sessionId": guest_id, "fullName": "Rohan Verma", "email": "rohan@example.com", "password": "password123"})
    check("A4. Signup after recommendations (migrate to account)", s == 201 and d.get("success") and d.get("token"))
    token_a = d.get("token", "")

    # Verify migration
    s, d = req("GET", "/api/profile", token=token_a)
    prof = d.get("profile", {})
    check("A5. Profile migrated (academic marks=94)", prof.get("marks") == 94)
    prefs = d.get("preferences", {})
    check("A5b. Preferences migrated (budget=200000)", prefs.get("annualTuitionBudget") == 200000)
    check("A5c. Phone migrated", prof.get("phone") == "+919876543210")

    s, d = req("GET", "/api/colleges/saved", token=token_a)
    check(f"A6. Saved colleges migrated ({len(d.get('saved', []))})", len(d.get("saved", [])) == 3)

    s, d = req("GET", "/api/colleges/recommendations", token=token_a)
    check(f"A7. Recommendations saved ({len(d.get('recommendations', []))})", len(d.get("recommendations", [])) > 0)

    s, d = req("GET", "/api/journey", token=token_a)
    check("A8. Journey progress migrated", len(d.get("progress", {}).get("completedSteps", "").split(",")) >= 8)

    # Guest session should be deleted after signup
    s, d = req("GET", "/api/guest/session?id=" + guest_id)
    check("A9. Guest session deleted after migration", s == 404)

    # Dashboard accessible
    s, d = req("GET", "/api/auth/me", token=token_a)
    check("A10. Dashboard accessible after signup", d.get("success") and d.get("user", {}).get("email") == "rohan@example.com")

    # ===================== Scenario B: Existing Student =====================
    print("\n[Scenario B: Existing Student — login + merge]")
    # Create an existing user first
    s, d = req("POST", "/api/auth/register", {"fullName": "Existing User", "email": "existing@example.com", "password": "password123"})
    check("B1. Create existing user account", d.get("success"))
    token_existing = d.get("token", "")
    # Give them existing data (different budget)
    req("PUT", "/api/profile", {"marks": 88}, token=token_existing)
    req("PUT", "/api/preferences", {"destination": "Abroad", "annualTuitionBudget": 500000}, token=token_existing)

    # Guest completes assessment
    s, d = req("POST", "/api/guest/session")
    guest_b_id = d.get("sessionId")
    complete_guest_journey(guest_b_id, "Guest B", "guestb@example.com")

    # Guest logs in instead of signup
    s, d = req("POST", "/api/auth/login", {"email": "existing@example.com", "password": "password123"})
    check("B2. Existing student logs in", d.get("success"))
    token_existing = d.get("token", token_existing)

    # Offer merge
    s, d = req("POST", "/api/guest/merge", {"sessionId": guest_b_id}, token=token_existing)
    check("B3. Merge guest assessment into existing account", d.get("success"))

    # Verify existing data NOT overwritten, guest data merged
    s, d = req("GET", "/api/profile", token=token_existing)
    prof = d.get("profile", {})
    prefs = d.get("preferences", {})
    # Existing marks (88) should NOT be overwritten by guest (94)
    check("B4. Existing academic data not overwritten (marks still 88)", prof.get("marks") == 88)
    # Existing destination (Abroad) should be preserved — merge only fills empty,
    # but destination was set, so it stays. Budget: existing was 500000, guest 200000.
    check("B4b. Existing preferences preserved (destination Abroad)", prefs.get("destination") == "Abroad")
    # Guest saved colleges should be merged (idempotent add)
    s, d = req("GET", "/api/colleges/saved", token=token_existing)
    check("B5. Guest saved colleges merged into existing account", len(d.get("saved", [])) >= 3)

    # Guest session deleted after merge
    s, d = req("GET", "/api/guest/session?id=" + guest_b_id)
    check("B6. Guest session deleted after merge", s == 404)

    # ===================== Scenario C: Registration Failure =====================
    print("\n[Scenario C: Registration Failure]")
    s, d = req("POST", "/api/guest/session")
    guest_c_id = d.get("sessionId")
    complete_guest_journey(guest_c_id, "Fail Test", "fail@example.com")

    # Attempt signup with invalid details (duplicate email — rohan already registered)
    s, d = req("POST", "/api/guest/signup", {"sessionId": guest_c_id, "fullName": "Fail Test", "email": "rohan@example.com", "password": "password123"})
    check("C1. Registration with duplicate email rejected (409)", s == 409)

    # Attempt with invalid email
    s, d = req("POST", "/api/guest/signup", {"sessionId": guest_c_id, "fullName": "Fail Test", "email": "notanemail", "password": "password123"})
    check("C2. Registration with invalid email rejected (400)", s == 400)

    # Attempt with short password
    s, d = req("POST", "/api/guest/signup", {"sessionId": guest_c_id, "fullName": "Fail Test", "email": "fail@example.com", "password": "123"})
    check("C3. Registration with short password rejected (400)", s == 400)

    # Guest session data preserved despite failures
    s, d = req("GET", "/api/guest/session?id=" + guest_c_id)
    check("C4. Guest information preserved after failed registrations", d.get("success") and d.get("session", {}).get("fullName") == "Fail Test")

    # Retry successfully
    s, d = req("POST", "/api/guest/signup", {"sessionId": guest_c_id, "fullName": "Fail Test", "email": "fail@example.com", "password": "password123"})
    check("C5. Retry registration successfully", s == 201 and d.get("success"))
    token_c = d.get("token", "")

    s, d = req("GET", "/api/profile", token=token_c)
    check("C6. All guest data migrated after successful retry", d.get("profile", {}).get("marks") == 94)

    # ===================== Scenario D: Returning Student =====================
    print("\n[Scenario D: Returning Student]")
    # Log out (token discarded), log back in
    req("POST", "/api/auth/logout")
    s, d = req("POST", "/api/auth/login", {"email": "rohan@example.com", "password": "password123"})
    check("D1. Returning student logs in", d.get("success"))
    token_d = d.get("token", "")

    s, d = req("GET", "/api/profile", token=token_d)
    check("D2. Dashboard retrieves saved academic profile (marks=94)", d.get("profile", {}).get("marks") == 94)

    s, d = req("GET", "/api/colleges/saved", token=token_d)
    check(f"D3. Saved colleges retrieved ({len(d.get('saved', []))})", len(d.get("saved", [])) == 3)

    s, d = req("GET", "/api/colleges/recommendations", token=token_d)
    check(f"D4. Previous recommendations retrieved ({len(d.get('recommendations', []))})", len(d.get("recommendations", [])) > 0)

    s, d = req("GET", "/api/journey", token=token_d)
    check("D5. Journey progress retrieved", len(d.get("progress", {}).get("completedSteps", "").split(",")) >= 8)

    # No duplicate account
    s, d = req("POST", "/api/auth/register", {"fullName": "Rohan Clone", "email": "rohan@example.com", "password": "password123"})
    check("D6. No duplicate account created (409)", s == 409)

    print("\n" + "=" * 60)
    print(f"RESULT: {PASS} passed, {FAIL} failed")
    print("=" * 60)
    return 0 if FAIL == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
