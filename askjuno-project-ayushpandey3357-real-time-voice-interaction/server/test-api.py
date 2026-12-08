#!/usr/bin/env python3
"""Ask Juno backend API test — full flow + two-account isolation."""
import json
import urllib.request
import urllib.error

BASE = "http://localhost:3001"


def req(method, path, body=None, token=None, raw=False):
    url = BASE + path
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(url, data=data, method=method)
    if body is not None:
        r.add_header("Content-Type", "application/json")
    if token:
        r.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(r, timeout=10) as resp:
            payload = resp.read().decode()
            return resp.status, json.loads(payload) if not raw else payload
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode() or "{}")


def main():
    print("=" * 60)
    print("ASK JUNO BACKEND API TEST")
    print("=" * 60)

    # --- 1. Health ---
    s, d = req("GET", "/api/health")
    print(f"\n[1] Health: {d}")

    # --- 2. Register student A ---
    s, d = req("POST", "/api/auth/register", {
        "fullName": "Rachel Sharma", "email": "rachel@example.com", "password": "password123"})
    print(f"\n[2] Register Rachel: status={s} success={d.get('success')} verified={d.get('user', {}).get('isVerified')}")
    token_a = d.get("token", "")
    verify_tok_a = d.get("verificationToken", "")

    # --- 3. Login A ---
    s, d = req("POST", "/api/auth/login", {"email": "rachel@example.com", "password": "password123"})
    print(f"[3] Login Rachel: success={d.get('success')}")
    token_a = d.get("token", token_a)

    # --- 4. Profile + preferences ---
    s, d = req("PUT", "/api/profile", {
        "highestQualification": "12th", "examinationName": "JEE Main",
        "marks": 94, "passingYear": "2025",
        "entranceExam": "JEE Advanced", "entranceScore": 91}, token=token_a)
    print(f"[4a] Profile: success={d.get('success')} marks={d.get('profile', {}).get('marks')}")

    s, d = req("PUT", "/api/preferences", {
        "destination": "India", "preferredCity": "Mumbai",
        "programmeLevel": "Bachelor's", "preferredCourse": "Computer Science",
        "annualTuitionBudget": 200000, "accommodationType": "College hostel",
        "accommodationBudget": 15000, "services": ["scholarship", "internship"]}, token=token_a)
    print(f"[4b] Preferences: success={d.get('success')} budget={d.get('preferences', {}).get('annualTuitionBudget')}")

    # --- 5. Journey save ---
    s, d = req("POST", "/api/journey/save", {
        "currentStep": "colleges",
        "completedSteps": "destination,location,programme,course,scorecard,budget,accommodation,services",
        "journeyStatus": "in_progress"}, token=token_a)
    print(f"[5] Journey save: success={d.get('success')} step={d.get('progress', {}).get('currentStep')}")

    # --- 6. Recommendations ---
    s, d = req("GET", "/api/colleges/recommendations", token=token_a)
    recs = d.get("recommendations", [])
    print(f"[6] Recommendations: count={d.get('count')}")
    for r in recs[:3]:
        print(f"      - {r['college']['name']} {r['score']}/100 ({r['risk']})")

    # --- 7. Save 3 colleges ---
    for cid in ["in-iit-bombay", "in-bits-pilani", "in-vnit-surathkal"]:
        s, d = req("POST", "/api/colleges/save", {"collegeId": cid}, token=token_a)
        print(f"[7] Saved {d.get('saved', {}).get('collegeName', '?')}: success={d.get('success')}")

    # --- 8. Add application ---
    s, d = req("POST", "/api/applications", {"collegeId": "in-iit-bombay", "status": "Application Started"}, token=token_a)
    print(f"[8] Application: success={d.get('success')} status={d.get('application', {}).get('status')}")

    # --- 9. Logout + re-login ---
    req("POST", "/api/auth/logout")
    s, d = req("POST", "/api/auth/login", {"email": "rachel@example.com", "password": "password123"})
    token_a = d.get("token", "")
    print(f"[9] Re-login Rachel: success={d.get('success')}")

    # --- 10. Verify persistence ---
    s, d = req("GET", "/api/journey", token=token_a)
    p = d.get("progress", {})
    print(f"[10a] Persistence journey: step={p.get('currentStep')} completed={p.get('completedSteps')}")
    s, d = req("GET", "/api/colleges/saved", token=token_a)
    print(f"[10b] Persistence saved colleges: {len(d.get('saved', []))}")
    s, d = req("GET", "/api/applications", token=token_a)
    print(f"[10c] Persistence applications: {len(d.get('applications', []))}")

    # --- 11. Generate report ---
    s, d = req("POST", "/api/reports/generate", {"email": "rachel@example.com"}, token=token_a)
    print(f"[11] Report: success={d.get('success')} provider={d.get('provider')} csv_rows={d.get('csv', '').count(chr(10)) if d.get('csv') else 0}")

    # --- 12. Two-account isolation ---
    print("\n" + "=" * 40)
    print("TWO-ACCOUNT ISOLATION TEST")
    print("=" * 40)
    s, d = req("POST", "/api/auth/register", {
        "fullName": "Priya Patel", "email": "priya@example.com", "password": "password123"})
    token_b = d.get("token", "")
    print(f"[12] Register Priya: success={d.get('success')}")

    # Priya saves different colleges
    for cid in ["ab-mit-usa", "ab-oxford-uk"]:
        req("POST", "/api/colleges/save", {"collegeId": cid}, token=token_b)
    # Priya sets different preferences
    req("PUT", "/api/preferences", {
        "destination": "Abroad", "preferredCountry": "USA",
        "programmeLevel": "Bachelor's", "preferredCourse": "Engineering",
        "annualTuitionBudget": 500000}, token=token_b)

    # Check Rachel's data is NOT visible to Priya
    s, d = req("GET", "/api/colleges/saved", token=token_b)
    priya_saved = [x["collegeName"] for x in d.get("saved", [])]
    print(f"[13a] Priya's saved colleges: {priya_saved}")
    s, d = req("GET", "/api/colleges/saved", token=token_a)
    rachel_saved = [x["collegeName"] for x in d.get("saved", [])]
    print(f"[13b] Rachel's saved colleges: {rachel_saved}")

    # Cross-check: Rachel's data must not contain Priya's colleges
    cross = [c for c in priya_saved if c in rachel_saved]
    print(f"[13c] Isolation check: Priya colleges found in Rachel's account = {cross} (should be empty)")
    print(f"[13d] Isolation: {'PASS ✅' if not cross else 'FAIL ❌'}")

    # --- 14. Auth failure cases ---
    print("\n" + "=" * 40)
    print("AUTH / SECURITY TESTS")
    print("=" * 40)
    s, d = req("POST", "/api/auth/login", {"email": "rachel@example.com", "password": "wrongpass"})
    print(f"[14a] Wrong password: status={s} (expect 401)")
    s, d = req("GET", "/api/profile")
    print(f"[14b] No token protected route: status={s} (expect 401)")
    s, d = req("POST", "/api/auth/register", {
        "fullName": "Rachel", "email": "rachel@example.com", "password": "password123"})
    print(f"[14c] Duplicate email: status={s} (expect 409)")
    s, d = req("POST", "/api/auth/register", {
        "fullName": "Test", "email": "invalid", "password": "password123"})
    print(f"[14d] Invalid email: status={s} (expect 400)")

    # --- 15. Forgot/reset password ---
    s, d = req("POST", "/api/auth/forgot-password", {"email": "priya@example.com"})
    reset_tok = d.get("resetToken", "")
    print(f"[15a] Forgot password: success={d.get('success')} resetToken_present={bool(reset_tok)}")
    if reset_tok:
        s, d = req("POST", "/api/auth/reset-password", {"token": reset_tok, "newPassword": "newpass123"})
        print(f"[15b] Reset password: success={d.get('success')}")
        s, d = req("POST", "/api/auth/login", {"email": "priya@example.com", "password": "newpass123"})
        print(f"[15c] Login with new password: success={d.get('success')}")

    print("\n" + "=" * 60)
    print("ALL API TESTS COMPLETE")
    print("=" * 60)


if __name__ == "__main__":
    main()
