const GRAPHQL_URL = 'https://leetcode.com/graphql';

async function lcGraphql(query, variables = {}) {
  const res = await fetch(GRAPHQL_URL, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ query, variables })
  });
  if (!res.ok) {
    throw new Error(`LeetCode HTTP ${res.status}`);
  }
  const json = await res.json();
  if (json.errors && json.errors.length) {
    throw new Error(json.errors[0].message || 'LeetCode GraphQL error');
  }
  return json.data;
}

export async function fetchCurrentUserStatus() {
  const query = `
    query globalData {
      userStatus {
        username
        isSignedIn
      }
    }
  `;
  const data = await lcGraphql(query);
  return data?.userStatus || { username: '', isSignedIn: false };
}

export async function fetchRecentAcSubmissions(username, limit = 20) {
  if (!username) return [];
  const query = `
    query recentAcSubmissions($username: String!, $limit: Int!) {
      recentAcSubmissionList(username: $username, limit: $limit) {
        id
        title
        titleSlug
        timestamp
        statusDisplay
        lang
      }
    }
  `;
  const data = await lcGraphql(query, { username, limit });
  return data?.recentAcSubmissionList || [];
}

/**
 * Fetches ALL accepted (solved) problem slugs for the currently logged-in LeetCode user.
 * Paginates cleanly through LeetCode's problemsetQuestionList filtered by status=AC.
 */
export async function fetchAllSolvedSlugsFromSession() {
  const status = await fetchCurrentUserStatus();
  if (!status?.isSignedIn) {
    return { signedIn: false, username: '', slugs: [] };
  }

  const query = `
    query problemsetQuestionList($categorySlug: String, $limit: Int, $skip: Int, $filters: QuestionListFilterInput) {
      problemsetQuestionList: questionList(
        categorySlug: $categorySlug
        limit: $limit
        skip: $skip
        filters: $filters
      ) {
        total: totalNum
        questions: data {
          titleSlug
          status
        }
      }
    }
  `;

  const slugs = [];
  const limit = 200;
  let skip = 0;
  let total = Infinity;

  while (skip < total && skip < 4000) {
    const data = await lcGraphql(query, {
      categorySlug: '',
      limit,
      skip,
      filters: { status: 'AC' }
    });
    const list = data?.problemsetQuestionList;
    if (!list) break;
    total = list.total ?? 0;
    const questions = list.questions || [];
    if (questions.length === 0) break;
    for (const q of questions) {
      if (q.titleSlug) slugs.push(q.titleSlug);
    }
    skip += questions.length;
  }

  return {
    signedIn: true,
    username: status.username || '',
    slugs
  };
}

/**
 * Verifies whether a target problem (or any problem if allowAny) has an Accepted
 * submission since dayStartMs.
 */
export async function verifyTodaySubmission({ targetSlug, username, dayStartMs, allowAny = false, validSlugs = null }) {
  let effectiveUser = username?.trim() || '';
  if (!effectiveUser) {
    try {
      const status = await fetchCurrentUserStatus();
      if (status?.isSignedIn && status.username) {
        effectiveUser = status.username;
      }
    } catch {
      // ignore
    }
  }

  if (!effectiveUser) {
    return {
      verified: false,
      reason: 'Not signed into LeetCode and no username configured. Sign in at leetcode.com or enter your username in Settings.'
    };
  }

  const subs = await fetchRecentAcSubmissions(effectiveUser, 20);
  const matching = subs.find(sub => {
    const tsMs = Number(sub.timestamp) * 1000;
    if (Number.isNaN(tsMs) || tsMs < dayStartMs) return false;
    if (allowAny) {
      return !validSlugs || validSlugs.has(sub.titleSlug);
    }
    return sub.titleSlug === targetSlug;
  });

  if (matching) {
    return {
      verified: true,
      username: effectiveUser,
      submission: matching
    };
  }

  return {
    verified: false,
    username: effectiveUser,
    reason: allowAny
      ? `No Accepted submission found today for ${effectiveUser}.`
      : `No Accepted submission found today for "${targetSlug}" (user: ${effectiveUser}).`
  };
}
