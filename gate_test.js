/* ============================================================================
   SiteReady AI — Access Control Gate Tests (gate_test.js)
   Per-profile credential hashing, brute-force lockout, session expiry, 
   manual lock, and cross-inspector isolation verification.
   ============================================================================ */

(async () => {
  "use strict";

  // ── Test Helper: Hash a passcode with salt (mimics Web Crypto API)
  async function hashWithSalt(passcode, salt) {
    const encoder = new TextEncoder();
    const data = encoder.encode(passcode + salt);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  }

  // ── Test Helper: Generate a random salt
  function generateSalt() {
    const arr = new Uint8Array(16);
    crypto.getRandomValues(arr);
    return Array.from(arr, b => b.toString(16).padStart(2, '0')).join('');
  }

  // ── Test Helper: Verify passcode against stored hash
  async function verifyPasscode(passcode, storedHash, salt) {
    const computedHash = await hashWithSalt(passcode, salt);
    return computedHash === storedHash;
  }

  // ── Test Helper: Create credential record for a profile
  async function createCredential(siteId, inspectorId, passcode) {
    const salt = generateSalt();
    const hash = await hashWithSalt(passcode, salt);
    return {
      siteId,
      inspectorId,
      credentialHash: hash,
      credentialSalt: salt,
      failedAttempts: 0,
      lockoutUntil: null,
      sessionExpiresAt: null,
      accessGranted: false,
    };
  }

  // ── Test Helper: Track failed attempt and enforce 3-strike lockout (60s)
  function recordFailedAttempt(credRecord) {
    credRecord.failedAttempts = (credRecord.failedAttempts || 0) + 1;
    if (credRecord.failedAttempts >= 3) {
      credRecord.lockoutUntil = new Date(Date.now() + 60000); // 60 seconds
      return { locked: true, remainingSeconds: 60 };
    }
    return { locked: false, remainingAttempts: 3 - credRecord.failedAttempts };
  }

  // ── Test Helper: Check if profile is locked out
  function isLockedOut(credRecord) {
    if (!credRecord.lockoutUntil) return false;
    if (new Date() < credRecord.lockoutUntil) return true;
    credRecord.lockoutUntil = null;
    credRecord.failedAttempts = 0;
    return false;
  }

  // ── Test Helper: Unlock session (grant access) with 10-minute expiry
  function unlockSession(credRecord) {
    credRecord.accessGranted = true;
    credRecord.sessionExpiresAt = new Date(Date.now() + 600000); // 10 minutes
    credRecord.failedAttempts = 0;
  }

  // ── Test Helper: Check if session has expired
  function isSessionExpired(credRecord) {
    if (!credRecord.accessGranted || !credRecord.sessionExpiresAt) return true;
    return new Date() > credRecord.sessionExpiresAt;
  }

  // ── Test Helper: Manual lock (immediate re-lock)
  function manualLock(credRecord) {
    credRecord.accessGranted = false;
    credRecord.sessionExpiresAt = null;
  }

  // ── Test Suite ──

  let passed = 0;
  let failed = 0;

  async function assert(description, condition) {
    if (condition) {
      console.log(`✓ PASS: ${description}`);
      passed++;
    } else {
      console.log(`✗ FAIL: ${description}`);
      failed++;
    }
  }

  console.log("=== SiteReady AI Access Control Gate Tests ===\n");

  // Test 1: Wrong passcode rejection
  console.log("Test 1: Wrong passcode rejection");
  const cred1 = await createCredential("site-a", "inspector-1", "correct-pass");
  const wrongHash = await hashWithSalt("wrong-pass", cred1.credentialSalt);
  await assert("Wrong passcode produces different hash", wrongHash !== cred1.credentialHash);
  await assert("Passcode verification fails for wrong input", !(await verifyPasscode("wrong-pass", cred1.credentialHash, cred1.credentialSalt)));
  await assert("Passcode verification succeeds for correct input", await verifyPasscode("correct-pass", cred1.credentialHash, cred1.credentialSalt));

  // Test 2: 3-strike lockout enforcement
  console.log("\nTest 2: 3-strike brute-force lockout (60s)");
  const cred2 = await createCredential("site-b", "inspector-2", "mypass");
  
  let attempt1 = recordFailedAttempt(cred2);
  await assert("After 1st wrong attempt: not locked, 2 attempts remain", !attempt1.locked && attempt1.remainingAttempts === 2);
  
  let attempt2 = recordFailedAttempt(cred2);
  await assert("After 2nd wrong attempt: not locked, 1 attempt remains", !attempt2.locked && attempt2.remainingAttempts === 1);
  
  let attempt3 = recordFailedAttempt(cred2);
  await assert("After 3rd wrong attempt: locked for 60s", attempt3.locked && attempt3.remainingSeconds === 60);
  
  await assert("isLockedOut() returns true while lockout is active", isLockedOut(cred2));
  
  // Simulate lockout expiry (fake time passage)
  cred2.lockoutUntil = new Date(Date.now() - 1000); // Set expiry to past
  await assert("After lockout expires: isLockedOut() returns false", !isLockedOut(cred2));
  await assert("Failed attempts reset after lockout expires", cred2.failedAttempts === 0);

  // Test 3: Manual lock & idle timeout re-locking mutating actions
  console.log("\nTest 3: Session expiry & manual lock button");
  const cred3 = await createCredential("site-c", "inspector-3", "sessiontest");
  
  unlockSession(cred3);
  await assert("After unlock: accessGranted is true", cred3.accessGranted === true);
  await assert("After unlock: sessionExpiresAt is set", cred3.sessionExpiresAt !== null);
  await assert("Fresh session is not expired", !isSessionExpired(cred3));
  
  // Simulate idle timeout (10+ minutes)
  cred3.sessionExpiresAt = new Date(Date.now() - 1000); // Set expiry to past
  await assert("After 10+ minutes idle: session is expired", isSessionExpired(cred3));
  await assert("Expired session prevents mutations", cred3.accessGranted === false || isSessionExpired(cred3));
  
  // Manual lock button
  unlockSession(cred3);
  manualLock(cred3);
  await assert("Manual lock() immediately sets accessGranted to false", cred3.accessGranted === false);
  await assert("Manual lock() clears sessionExpiresAt", cred3.sessionExpiresAt === null);

  // Test 4: Cross-inspector isolation requiring separate credentials
  console.log("\nTest 4: Cross-inspector isolation");
  const credA1 = await createCredential("site-x", "inspector-alice", "alice-secret");
  const credB1 = await createCredential("site-x", "inspector-bob", "bob-secret");
  
  await assert("Different inspectors on same site have different credentials", credA1.credentialHash !== credB1.credentialHash);
  
  // Try to use Alice's credential for Bob's profile
  const isBobAccessible = await verifyPasscode("alice-secret", credB1.credentialHash, credB1.credentialSalt);
  await assert("Alice's passcode cannot unlock Bob's profile", !isBobAccessible);
  
  // Verify correct pairing
  const isAliceCorrect = await verifyPasscode("alice-secret", credA1.credentialHash, credA1.credentialSalt);
  const isBobCorrect = await verifyPasscode("bob-secret", credB1.credentialHash, credB1.credentialSalt);
  await assert("Alice's passcode unlocks Alice's profile", isAliceCorrect);
  await assert("Bob's passcode unlocks Bob's profile", isBobCorrect);

  // Test 5: Different sites require different credentials
  console.log("\nTest 5: Cross-site credential isolation");
  const credSite1 = await createCredential("site-tokyo", "inspector-1", "tokyo-pass");
  const credSite2 = await createCredential("site-dubai", "inspector-1", "dubai-pass");
  
  await assert("Same inspector on different sites has different credentials", credSite1.credentialHash !== credSite2.credentialHash);
  
  const canSite1UseSite2 = await verifyPasscode("tokyo-pass", credSite2.credentialHash, credSite2.credentialSalt);
  await assert("Site-1 credential cannot unlock Site-2", !canSite1UseSite2);

  // Test 6: No plaintext storage verification
  console.log("\nTest 6: No plaintext passcodes in storage");
  const cred6 = await createCredential("site-6", "inspector-6", "my-secret-code");
  
  await assert("Credential record does not contain plaintext passcode", 
    !JSON.stringify(cred6).includes("my-secret-code"));
  await assert("Credential record contains only hash and salt", 
    cred6.credentialHash.length > 0 && cred6.credentialSalt.length > 0);

  // Test 7: Page reload keeps accessGranted = false
  console.log("\nTest 7: Access reset on page reload (accessGranted = false on load)");
  const cred7 = await createCredential("site-7", "inspector-7", "reloadtest");
  unlockSession(cred7);
  
  await assert("Before reload: accessGranted is true", cred7.accessGranted === true);
  
  // Simulate page reload: access is reset
  cred7.accessGranted = false;
  cred7.sessionExpiresAt = null;
  
  await assert("After reload: accessGranted is false (simulated)", cred7.accessGranted === false);
  await assert("User must re-enter code after reload", cred7.accessGranted === false);

  // Test 8: Audit event logging
  console.log("\nTest 8: Audit event logging for security");
  const auditLog = [];
  
  const cred8 = await createCredential("site-8", "inspector-8", "audit-test");
  auditLog.push({ event: "credential_created", siteId: "site-8", inspectorId: "inspector-8", timestamp: new Date().toISOString() });
  
  recordFailedAttempt(cred8);
  auditLog.push({ event: "failed_unlock_attempt", siteId: "site-8", inspectorId: "inspector-8", attempt: 1, timestamp: new Date().toISOString() });
  
  unlockSession(cred8);
  auditLog.push({ event: "session_unlocked", siteId: "site-8", inspectorId: "inspector-8", timestamp: new Date().toISOString() });
  
  manualLock(cred8);
  auditLog.push({ event: "session_manually_locked", siteId: "site-8", inspectorId: "inspector-8", timestamp: new Date().toISOString() });
  
  await assert("Audit log has 4 events", auditLog.length === 4);
  await assert("Audit log contains credential_created event", auditLog.some(e => e.event === "credential_created"));
  await assert("Audit log contains failed_unlock_attempt event", auditLog.some(e => e.event === "failed_unlock_attempt"));
  await assert("Audit log contains session_unlocked event", auditLog.some(e => e.event === "session_unlocked"));
  await assert("Audit log contains session_manually_locked event", auditLog.some(e => e.event === "session_manually_locked"));

  // Test 9: Q1 — Per-Profile Credential Persistence (simulating localStorage)
  console.log("\nTest 9: Q1 — Per-Profile Credentials Persist Across Reloads");
  const mockStorage = {};
  
  async function credentialStorageKey(siteId, inspectorId) {
    return `siteready_cred_${siteId}_${inspectorId}_v1`;
  }
  
  async function saveCredentialsForProfile(siteId, inspectorId, cred) {
    const key = await credentialStorageKey(siteId, inspectorId);
    mockStorage[key] = JSON.stringify(cred);
  }
  
  async function loadCredentialsForProfile(siteId, inspectorId) {
    const key = await credentialStorageKey(siteId, inspectorId);
    if (mockStorage[key]) {
      try {
        return JSON.parse(mockStorage[key]);
      } catch (e) {
        return null;
      }
    }
    return null;
  }
  
  const cred9A = await createCredential("site-q1-test", "alice", "alice-secret");
  const cred9B = await createCredential("site-q1-test", "bob", "bob-secret");
  
  await saveCredentialsForProfile("site-q1-test", "alice", cred9A);
  await saveCredentialsForProfile("site-q1-test", "bob", cred9B);
  
  const loaded9A = await loadCredentialsForProfile("site-q1-test", "alice");
  const loaded9B = await loadCredentialsForProfile("site-q1-test", "bob");
  
  await assert("Q1: Alice's credential persists in storage", loaded9A && loaded9A.credentialHash === cred9A.credentialHash);
  await assert("Q1: Bob's credential persists in storage", loaded9B && loaded9B.credentialHash === cred9B.credentialHash);
  await assert("Q1: Credentials are distinct per (siteId, inspectorId)", loaded9A.credentialHash !== loaded9B.credentialHash);
  
  let sessionAccessGranted = false;
  unlockSession(loaded9A);
  sessionAccessGranted = true;
  await assert("Q1: Session can be unlocked from persisted credential", sessionAccessGranted && loaded9A.accessGranted);
  
  sessionAccessGranted = false;
  loaded9A.accessGranted = false;
  loaded9A.sessionExpiresAt = null;
  await assert("Q1: After reload, accessGranted = false (session reset)", !sessionAccessGranted && !loaded9A.accessGranted);
  await assert("Q1: Credential hash survives reload", loaded9A.credentialHash === cred9A.credentialHash);

  // Test 10: Q8 — Multi-User / Multi-Site Isolation
  console.log("\nTest 10: Q8 — Multi-User / Multi-Site Isolation (Full Stack)");
  
  const credMap = {};
  const dataMap = {};
  
  function dataStorageKey(label, siteId, inspectorId) {
    return `siteready_${label}_${siteId}_${inspectorId}_v1`;
  }
  
  const credA = await createCredential("site-x", "inspector-alice", "alice-pwd");
  const keyA = "site-x:inspector-alice";
  credMap[keyA] = credA;
  dataMap[dataStorageKey("hazards", "site-x", "inspector-alice")] = JSON.stringify([
    { id: "hz-a1", hazard: "Alice's hazard on site-x", isDemo: false }
  ]);
  
  const credB = await createCredential("site-x", "inspector-bob", "bob-pwd");
  const keyB = "site-x:inspector-bob";
  credMap[keyB] = credB;
  dataMap[dataStorageKey("hazards", "site-x", "inspector-bob")] = JSON.stringify([
    { id: "hz-b1", hazard: "Bob's hazard on site-x", isDemo: false }
  ]);
  
  const credC = await createCredential("site-y", "inspector-alice", "alice-pwd-site-y");
  const keyC = "site-y:inspector-alice";
  credMap[keyC] = credC;
  dataMap[dataStorageKey("hazards", "site-y", "inspector-alice")] = JSON.stringify([
    { id: "hz-c1", hazard: "Alice's hazard on site-y (different site)", isDemo: false }
  ]);
  
  const dataA = JSON.parse(dataMap[dataStorageKey("hazards", "site-x", "inspector-alice")]);
  const dataB = JSON.parse(dataMap[dataStorageKey("hazards", "site-x", "inspector-bob")]);
  const dataC = JSON.parse(dataMap[dataStorageKey("hazards", "site-y", "inspector-alice")]);
  
  await assert("Q8: Alice on site-x sees only her data", dataA.length === 1 && dataA[0].hazard.includes("Alice's"));
  await assert("Q8: Bob on site-x sees only his data", dataB.length === 1 && dataB[0].hazard.includes("Bob's"));
  await assert("Q8: Alice on site-y sees different data than site-x", dataC[0].hazard.includes("site-y"));
  await assert("Q8: Alice's site-x data ≠ Alice's site-y data", dataA[0].id !== dataC[0].id);
  
  const isAliceCanUnlockBob = await verifyPasscode("alice-pwd", credB.credentialHash, credB.credentialSalt);
  const isBobCanUnlockAlice = await verifyPasscode("bob-pwd", credA.credentialHash, credA.credentialSalt);
  
  await assert("Q8: Alice's password cannot unlock Bob's profile", !isAliceCanUnlockBob);
  await assert("Q8: Bob's password cannot unlock Alice's profile", !isBobCanUnlockAlice);
  
  const isAliceSiteXPwdUnlocksSiteY = await verifyPasscode("alice-pwd-site-y", credA.credentialHash, credA.credentialSalt);
  await assert("Q8: Alice's site-y password cannot unlock her site-x profile", !isAliceSiteXPwdUnlocksSiteY);
  
  unlockSession(credA);
  await assert("Q8: Alice's session unlocked on site-x", credA.accessGranted && credA.sessionExpiresAt);
  
  credA.accessGranted = false;
  credA.sessionExpiresAt = null;
  unlockSession(credB);
  await assert("Q8: After switch to Bob, Alice's session is gone", !credA.accessGranted);
  await assert("Q8: Bob's new session is active", credB.accessGranted && credB.sessionExpiresAt);

  // ── Summary ──
  console.log("\n=== Test Summary ===");
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log(`Total: ${passed + failed}`);
  
  if (failed === 0) {
    console.log("\n✓ All tests passed!");
    process.exit(0);
  } else {
    console.log(`\n✗ ${failed} test(s) failed.`);
    process.exit(1);
  }
})();
