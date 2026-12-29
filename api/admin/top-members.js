// /api/admin/top-members.js
// Returns most active members

const { createClient } = require("@supabase/supabase-js");
const { attachTableBadgeFields, tallyExamPassCountsFromRows } = require("../../lib/admin-gate-stats");
const { excludeFromAdminTiles } = require("../../lib/academy-paid-plan");

const { assertAdminRequest } = require('../../lib/assertAdminRequest');

module.exports = async (req, res) => {
  const auth = await assertAdminRequest(req, res);
  if (!auth) return;
  try {
    const { limit = 20, period = '30d' } = req.query;
    
    const supabase = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const now = new Date();
    let startDate;
    if (period === '24h') {
      startDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    } else if (period === '7d') {
      startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    } else {
      startDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    }

    // Get all events in period with created_at for login tracking
    const { data: events, error } = await supabase
      .from('academy_events')
      .select('member_id, email, event_type, created_at')
      .not('member_id', 'is', null)
      .gte('created_at', startDate.toISOString());

    if (error) throw error;

    // Get all-time events for all-time login days calculation
    const { data: allTimeEvents, error: allTimeError } = await supabase
      .from('academy_events')
      .select('member_id, event_type, created_at')
      .not('member_id', 'is', null);

    if (allTimeError) throw allTimeError;

    // Build all-time login days map (member_id -> Set of distinct dates)
    // Count member_login, dashboard_access, and module_open events as "logins"
    const allTimeLoginMap = {};
    if (allTimeEvents) {
      allTimeEvents.forEach(event => {
        const key = event.member_id;
        if (!allTimeLoginMap[key]) {
          allTimeLoginMap[key] = new Set();
        }
        if (event.created_at && (event.event_type === 'member_login' || event.event_type === 'dashboard_access' || event.event_type === 'module_open')) {
          // Use UTC date directly from the timestamp (consistent with database storage)
          // The database stores timestamps in UTC, so we extract the date part
          const eventDate = new Date(event.created_at);
          // Extract date in UTC (YYYY-MM-DD format)
          const dateOnly = eventDate.toISOString().split('T')[0];
          allTimeLoginMap[key].add(dateOnly);
        }
      });
    }

    // Aggregate by member (for period-specific data)
    const memberMap = {};
    events.forEach(event => {
      const key = event.member_id;
      if (!memberMap[key]) {
        memberMap[key] = {
          member_id: key,
          email: event.email || null,
          event_count: 0,
          module_opens: 0,
          login_dates: new Set(), // Track distinct dates in period
          last_login: null // Track most recent event date
        };
      }
      memberMap[key].event_count++;
      if (event.event_type === 'module_open') {
        memberMap[key].module_opens++;
      }
      
      // Track login dates (distinct days with activity in period)
      // Count member_login, dashboard_access, and module_open events as "logins"
      if (event.created_at && (event.event_type === 'member_login' || event.event_type === 'dashboard_access' || event.event_type === 'module_open')) {
        // Use UTC date directly from the timestamp (consistent with database storage)
        const eventDate = new Date(event.created_at);
        // Extract date in UTC (YYYY-MM-DD format)
        const dateOnly = eventDate.toISOString().split('T')[0];
        memberMap[key].login_dates.add(dateOnly);
        
        // Update last login if this event is more recent
        if (!memberMap[key].last_login || new Date(event.created_at) > new Date(memberMap[key].last_login)) {
          memberMap[key].last_login = event.created_at;
        }
      }
    });
    
    // Convert Sets to counts and add all-time login days
    Object.keys(memberMap).forEach(key => {
      memberMap[key].login_days_30d = memberMap[key].login_dates.size;
      delete memberMap[key].login_dates; // Remove Set, keep count
      // Add all-time login days from the all-time map
      memberMap[key].login_days_alltime = allTimeLoginMap[key] ? allTimeLoginMap[key].size : 0;
    });

    // Enrich with cached name/email (prefer Memberstack profile)
    const memberIds = Object.keys(memberMap);
    const profileMap = {};
    if (memberIds.length > 0) {
      const { data: memberProfiles, error: memberError } = await supabase
        .from('ms_members_cache')
        .select('member_id, name, email, raw, plan_summary')
        .in('member_id', memberIds);

      if (!memberError && memberProfiles) {
        memberProfiles.forEach(profile => {
          profileMap[profile.member_id] = profile;
        });

        Object.keys(memberMap).forEach(key => {
          const profile = profileMap[key];
          if (profile?.name) {
            memberMap[key].name = profile.name;
          }
          if (profile?.email) {
            memberMap[key].email = profile.email;
          }
        });
      }
    }

    // Get question counts per member (excluding example questions)
    if (memberIds.length > 0) {
      const { data: questionCounts, error: qaError } = await supabase
        .from('academy_qa_questions')
        .select('member_id')
        .in('member_id', memberIds)
        .eq('is_example', false); // Exclude example questions
      
      if (!qaError && questionCounts) {
        // Count questions per member
        const questionCountMap = {};
        questionCounts.forEach(q => {
          questionCountMap[q.member_id] = (questionCountMap[q.member_id] || 0) + 1;
        });
        
        // Add question counts to member data
        Object.keys(memberMap).forEach(key => {
          memberMap[key].questions_asked = questionCountMap[key] || 0;
        });
      } else {
        // If error, set all to 0
        Object.keys(memberMap).forEach(key => {
          memberMap[key].questions_asked = 0;
        });
      }
    } else {
      // No members, set all to 0
      Object.keys(memberMap).forEach(key => {
        memberMap[key].questions_asked = 0;
      });
    }

    // Exam passes per member (for badge level column)
    const passCountsByMember = {};
    if (memberIds.length > 0) {
      const { data: examRows, error: examErr } = await supabase
        .from('module_results_ms')
        .select('memberstack_id, module_id, passed')
        .in('memberstack_id', memberIds);
      if (!examErr && examRows) {
        tallyExamPassCountsFromRows(examRows.filter((row) => row.passed)).forEach((counts, memberId) => {
          passCountsByMember[memberId] = counts;
        });
      }
    }

    // Convert to array
    const members = Object.values(memberMap).map((row) => {
      const profile = profileMap[row.member_id];
      if (profile) {
        const plan = profile.plan_summary || {};
        const examCounts = passCountsByMember[row.member_id] || {
          foundationExamsPassed: 0,
          compositionExamsPassed: 0,
        };
        attachTableBadgeFields(
          row,
          profile.raw,
          examCounts.foundationExamsPassed,
          !!plan.is_paid,
          row.last_login,
          examCounts.compositionExamsPassed
        );
      }
      return row;
    });

    const visible = members.filter((row) => !excludeFromAdminTiles({
      email: row.email,
      member_id: row.member_id,
      plan_summary: profileMap[row.member_id]?.plan_summary,
      source: profileMap[row.member_id]?.plan_summary?.source
    }));

    // Sort by event_count descending
    visible.sort((a, b) => b.event_count - a.event_count);

    // Return top N
    return res.status(200).json(visible.slice(0, parseInt(limit)));
  } catch (error) {
    console.error('[top-members] Error:', error);
    return res.status(500).json({ error: error.message });
  }
};
