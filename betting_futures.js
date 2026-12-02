
'use strict';

const model = require('./betting_futures_model');
const lines = require('./betting_lines');
const crypto = require('crypto');

const now = () => Math.floor(Date.now() / 1000);

const dateAt = (d, h = '00:00:00') =>
  Date.parse(d + 'T' + h + 'Z') / 1000;

const dayString = t =>
  new Date(t * 1000).toISOString().slice(0, 10);

function init(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pb_futures_seasons (
      season INTEGER PRIMARY KEY,
      open_ts INTEGER NOT NULL,
      close_ts INTEGER NOT NULL,
      final_date TEXT NOT NULL,
      final_event TEXT NOT NULL,
      manual INTEGER NOT NULL DEFAULT 0,
      paused INTEGER NOT NULL DEFAULT 0,
      max_stake INTEGER NOT NULL DEFAULT 10000,
      actual REAL,
      settled_ts INTEGER
    );

    CREATE TABLE IF NOT EXISTS pb_futures_wagers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      season INTEGER NOT NULL
        REFERENCES pb_futures_seasons(season),
      choice TEXT NOT NULL CHECK(
        choice IN ('far_less','less','more','far_more')
      ),
      stake INTEGER NOT NULL CHECK(stake > 0),
      line REAL NOT NULL,
      threshold REAL NOT NULL,
      odds INTEGER NOT NULL,
      potential INTEGER NOT NULL,
      placed_ts INTEGER NOT NULL,
      result TEXT NOT NULL DEFAULT 'pending',
      payout INTEGER NOT NULL DEFAULT 0,
      request_id TEXT NOT NULL,
      UNIQUE(user_id, request_id)
    );

    CREATE INDEX IF NOT EXISTS pb_futures_season_idx
      ON pb_futures_wagers(season, result);

    CREATE TABLE IF NOT EXISTS pb_futures_projections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      season INTEGER NOT NULL,
      line REAL NOT NULL,
      details TEXT NOT NULL,
      created_ts INTEGER NOT NULL
    );
  `);
}

function events(db, season) {
  return db.prepare(`
    SELECT
      e.*,
      COALESCE(
        d.local_date,
        date(e.start_ts, 'unixepoch')
      ) AS local_date,
      s.lineup_json
    FROM pb_betting_events e
    LEFT JOIN pb_dci_event_dates d
      ON d.event_id = e.id
    LEFT JOIN pb_dci_event_sources s
      ON s.event_id = e.id
    WHERE e.season = ?
      AND e.status != 'canceled'
    ORDER BY local_date
  `).all(season).filter(e => e.local_date);
}

function localMidnight(
  d,
  zone = 'America/Indiana/Indianapolis'
) {
  const target = Date.parse(d + 'T00:00:00Z');

  let t = target;

  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  });

  for (let i = 0; i < 3; i++) {
    const p = Object.fromEntries(
      f.formatToParts(new Date(t))
        .map(x => [x.type, x.value])
    );

    t += target - Date.parse(
      `${p.year}-${p.month}-${p.day}T` +
      `${p.hour}:${p.minute}:${p.second}Z`
    );
  }

  return t / 1000;
}

// ==========================================
// CHAMPIONSHIP SCHEDULE DETECTION
// ==========================================

function eventName(e) {
  return `${e.name || ''} ${e.id || ''} ${e.source_url || ''}`
    .replace(/[-_]/g, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function isChampionship(e) {
  const name = eventName(e);

  return (
    /world championships?/.test(name) &&
    !/open class|all age|sound\s*sport/.test(name)
  );
}

function isFinals(e) {
  const name = eventName(e);

  return (
    isChampionship(e) &&
    /\bfinals?\b/.test(name) &&
    !/semi|prelim/.test(name)
  );
}

function isPrelims(e) {
  return (
    isChampionship(e) &&
    /prelim/.test(eventName(e))
  );
}

function discover(db, season) {
  const ev = events(db, season);

  const finals = ev.filter(isFinals);

  const prelim = ev.filter(isPrelims);

  // Published corps lineups are no longer required.
  // The confirmed competition date is sufficient.

  const first = ev.find(e => {
    const name = eventName(e);

    return (
      !isChampionship(e) &&
      !/all age|sound\s*sport|open class|clinic|exhibition/.test(name)
    );
  });

  if (!first || !finals.length || !prelim.length) {
    return;
  }

  const f = finals[finals.length - 1];
  const p = prelim[0];

  // Open 21 days before the opening competition.

  const open = localMidnight(
    dayString(
      dateAt(first.local_date) - 21 * 86400
    )
  );

  // Close at midnight on the day before Prelims.

  const close = localMidnight(
    dayString(
      dateAt(p.local_date) - 86400
    )
  );

  if (
    !Number.isFinite(open) ||
    !Number.isFinite(close) ||
    open >= close ||
    p.local_date >= f.local_date
  ) {
    return;
  }

  db.prepare(`
    INSERT INTO pb_futures_seasons (
      season,
      open_ts,
      close_ts,
      final_date,
      final_event
    )
    VALUES (?, ?, ?, ?, ?)

    ON CONFLICT(season) DO UPDATE SET
      open_ts = excluded.open_ts,
      close_ts = excluded.close_ts,
      final_date = excluded.final_date,
      final_event = excluded.final_event

    WHERE manual = 0
      AND settled_ts IS NULL
      AND NOT EXISTS (
        SELECT 1
        FROM pb_futures_wagers
        WHERE season = excluded.season
      )
  `).run(
    season,
    open,
    close,
    f.local_date,
    f.id
  );
}

// ==========================================
// GEM WALLET
// ==========================================

function wallet(db, uid) {
  db.prepare(`
    INSERT OR IGNORE INTO pb_betting_wallets (
      user_id,
      balance
    )
    VALUES (?, 200)
  `).run(uid);

  return db.prepare(`
    SELECT balance
    FROM pb_betting_wallets
    WHERE user_id = ?
  `).get(uid).balance;
}

function ledger(db, uid, delta, reason, id) {
  db.prepare(`
    INSERT INTO pb_betting_ledger (
      user_id,
      delta,
      reason
    )
    VALUES (?, ?, ?)
  `).run(
    uid,
    delta,
    `futures_${reason}:${id}`
  );
}

// ==========================================
// AUTOMATIC FUTURES SETTLEMENT
// ==========================================

function settle(db, s) {
  if (
    s.settled_ts != null ||
    now() < s.close_ts ||
    process.env.DCI_AUTO_SETTLE_ENABLED !== 'true'
  ) {
    return;
  }

  const event = db.prepare(`
    SELECT *
    FROM pb_betting_events
    WHERE id = ?
  `).get(s.final_event);

  if (
    !event ||
    event.status !== 'completed' ||
    !isFinals(event)
  ) {
    return;
  }

  const slug = String(event.source_url || '')
    .split('/')
    .filter(Boolean)
    .pop();

  if (!slug) {
    return;
  }

  const rows = db.prepare(`
    SELECT *
    FROM pb_dci_verified_scores
    WHERE season = ?
      AND date = ?
      AND event_slug = ?
  `).all(
    s.season,
    s.final_date,
    slug
  ).filter(model.world);

  const distinct = new Map(
    rows.map(r => [r.corps_key, r])
  );

  // Require a complete World Class Finals recap.

  if (
    distinct.size !== 12 ||
    [...distinct.values()].some(r =>
      !Number.isFinite(r.total) ||
      r.total <= 0 ||
      r.total > 100
    )
  ) {
    return;
  }

  const actual = Math.max(
    ...[...distinct.values()].map(r => r.total)
  );

  db.transaction(() => {
    const claimed = db.prepare(`
      UPDATE pb_futures_seasons
      SET actual = ?,
          settled_ts = ?
      WHERE season = ?
        AND settled_ts IS NULL
    `).run(
      actual,
      now(),
      s.season
    );

    if (claimed.changes !== 1) {
      return;
    }

    const wagers = db.prepare(`
      SELECT *
      FROM pb_futures_wagers
      WHERE season = ?
        AND result = 'pending'
    `).all(s.season);

    for (const b of wagers) {
      const result = model.outcome(
        actual,
        b.threshold,
        b.choice
      );

      const payout =
        result === 'won'
          ? b.potential
          : result === 'push'
            ? b.stake
            : 0;

      db.prepare(`
        UPDATE pb_futures_wagers
        SET result = ?,
            payout = ?
        WHERE id = ?
      `).run(
        result,
        payout,
        b.id
      );

      if (payout) {
        wallet(db, b.user_id);

        db.prepare(`
          UPDATE pb_betting_wallets
          SET balance = balance + ?
          WHERE user_id = ?
        `).run(
          payout,
          b.user_id
        );

        ledger(
          db,
          b.user_id,
          payout,
          result,
          b.id
        );
      }
    }
  }).immediate();
}

// ==========================================
// CURRENT FUTURES MARKET STATE
// ==========================================

function state(db, season, uid, admin = false) {
  discover(db, season);

  let s = db.prepare(`
    SELECT *
    FROM pb_futures_seasons
    WHERE season = ?
  `).get(season);

  if (!s) {
    return {
      season,
      status: 'awaiting_schedule',
      message:
        'Waiting for confirmed opening competition, ' +
        'World Championships Prelims and Finals dates.'
    };
  }

  settle(db, s);

  s = db.prepare(`
    SELECT *
    FROM pb_futures_seasons
    WHERE season = ?
  `).get(season);

  const wagers = db.prepare(`
    SELECT *
    FROM pb_futures_wagers
    WHERE season = ?
  `).all(season);

  const status =
    s.settled_ts != null
      ? 'settled'
      : s.paused
        ? 'paused'
        : now() < s.open_ts
          ? 'scheduled'
          : now() >= s.close_ts
            ? 'closed'
            : 'open';

  let projection = null;

  const latest = db.prepare(`
    SELECT *
    FROM pb_futures_projections
    WHERE season = ?
    ORDER BY id DESC
    LIMIT 1
  `).get(season);

  if (
    status === 'closed' ||
    status === 'settled'
  ) {
    if (latest) {
      projection = JSON.parse(latest.details);
    }
  } else {
    const roster = new Map();

    for (const e of events(db, season)) {
      try {
        const lineup = JSON.parse(
          e.lineup_json || '[]'
        );

        for (const r of lineup) {
          if (model.world(r)) {
            roster.set(
              lines.canonicalCorps(r.corps),
              r.corps
            );
          }
        }
      } catch {}
    }

    const asOf = dayString(now());
    const data = lines.history(db);

    projection = model.project(data, {
      season,
      finalDate: s.final_date,
      asOf,
      roster: [...roster.values()],
      canonical: lines.canonicalCorps
    });

    if (projection) {
      const details = JSON.stringify(projection);

      if (!latest || latest.details !== details) {
        db.prepare(`
          INSERT INTO pb_futures_projections (
            season,
            line,
            details,
            created_ts
          )
          VALUES (?, ?, ?, ?)
        `).run(
          season,
          projection.line,
          details,
          now()
        );
      }
    }
  }

  const q = projection
    ? model.quotes(
        projection.line,
        projection.sigma,
        wagers
      )
    : [];

  const own = wagers
    .filter(b => b.user_id === uid)
    .reverse();

  return {
    season,
    status,
    open_ts: s.open_ts,
    close_ts: s.close_ts,
    final_date: s.final_date,
    actual: s.actual,
    max_stake: s.max_stake,
    line: projection?.line ?? null,
    quotes: q,
    own,
    balance: wallet(db, uid),

    ...(admin ? {
      projection,
      previous: latest?.line ?? null,

      totalWagers: wagers.length,

      totalStake: wagers.reduce(
        (a, b) => a + b.stake,
        0
      ),

      liability: wagers
        .filter(b => b.result === 'pending')
        .reduce(
          (a, b) => a + b.potential,
          0
        ),

      paused: !!s.paused,

      final_event: s.final_event,

      history: db.prepare(`
        SELECT line, created_ts
        FROM pb_futures_projections
        WHERE season = ?
        ORDER BY id DESC
        LIMIT 50
      `).all(season)

    } : {})
  };
}

// ==========================================
// EXPRESS ROUTES
// ==========================================

function mount(app, getConn) {
  function dbCall(fn) {
    const db = getConn();

    try {
      return fn(db);
    } finally {
      db.close();
    }
  }

  dbCall(init);

  const login = (req, res, next) =>
    req.session?.uid
      ? next()
      : res.status(401).json({
          error: 'Sign in required'
        });

  const admin = (req, res, next) =>
    Number(res.locals.me?.is_admin) === 1
      ? next()
      : res.status(403).json({
          error: 'Administrator required'
        });

  const seasonOf = req => {
    const n = Number(
      req.query.season ||
      req.body?.season ||
      new Date().getUTCFullYear()
    );

    if (
      !Number.isInteger(n) ||
      n < 2022 ||
      n > 2100
    ) {
      throw Error('Invalid season');
    }

    return n;
  };

  const token = req =>
    req.session.pbFuturesCsrf ||
    (
      req.session.pbFuturesCsrf =
        crypto.randomBytes(32).toString('hex')
    );

  const protect = (req, res, next) => {
    if (
      !req.session.pbFuturesCsrf ||
      req.get('x-futures-csrf') !==
        req.session.pbFuturesCsrf
    ) {
      return res.status(403).json({
        error: 'Invalid request token'
      });
    }

    next();
  };

  const wrap = fn => (req, res) => {
    res.set(
      'Cache-Control',
      'private, no-store'
    );

    try {
      res.json(fn(req));
    } catch (e) {
      console.error('[futures]', e.message);

      res.status(400).json({
        error: e.message
      });
    }
  };

  // PUBLIC MARKET API

  app.get(
    '/api/futures',
    login,
    wrap(req =>
      dbCall(db => ({
        ...state(
          db,
          seasonOf(req),
          Number(req.session.uid)
        ),
        csrf: token(req)
      }))
    )
  );

  // ADMIN MARKET API

  app.get(
    '/api/admin/futures',
    login,
    admin,
    wrap(req =>
      dbCall(db => ({
        ...state(
          db,
          seasonOf(req),
          Number(req.session.uid),
          true
        ),
        csrf: token(req)
      }))
    )
  );

  // ========================================
  // PLACE FUTURES WAGER
  // ========================================

  app.post(
    '/api/futures/wager',
    login,
    protect,
    wrap(req =>
      dbCall(db => {
        const uid = Number(req.session.uid);
        const season = seasonOf(req);
        const b = req.body || {};

        const stake = Number(b.stake);
        const choice = String(b.choice);

        const requestId = String(
          b.request_id || ''
        );

        if (
          !Object.hasOwn(model.choices, choice) ||
          !Number.isSafeInteger(stake) ||
          stake < 1 ||
          !/^[a-zA-Z0-9-]{16,100}$/.test(requestId)
        ) {
          throw Error('Invalid wager');
        }

        return db.transaction(() => {
          const existing = db.prepare(`
            SELECT *
            FROM pb_futures_wagers
            WHERE user_id = ?
              AND request_id = ?
          `).get(
            uid,
            requestId
          );

          if (existing) {
            return {
              ok: true,
              wager: existing,
              balance: wallet(db, uid)
            };
          }

          const s = state(
            db,
            season,
            uid
          );

          if (
            s.status !== 'open' ||
            s.line == null ||
            stake > s.max_stake
          ) {
            throw Error(
              'Market unavailable or stake above maximum'
            );
          }

          const q = s.quotes.find(
            x => x.choice === choice
          );

          if (!q) {
            throw Error('Selection unavailable');
          }

          if (
            Number(b.line) !== s.line ||
            Number(b.odds) !== q.odds
          ) {
            throw Error(
              'The line or odds changed. ' +
              'Review the updated quote.'
            );
          }

          const potential = model.payout(
            stake,
            q.odds
          );

          const paid = db.prepare(`
            UPDATE pb_betting_wallets
            SET balance = balance - ?
            WHERE user_id = ?
              AND balance >= ?
          `).run(
            stake,
            uid,
            stake
          );

          if (paid.changes !== 1) {
            throw Error('Not enough Gems');
          }

          const r = db.prepare(`
            INSERT INTO pb_futures_wagers (
              user_id,
              season,
              choice,
              stake,
              line,
              threshold,
              odds,
              potential,
              placed_ts,
              request_id
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            uid,
            season,
            choice,
            stake,
            s.line,
            q.threshold,
            q.odds,
            potential,
            now(),
            requestId
          );

          ledger(
            db,
            uid,
            -stake,
            'stake',
            r.lastInsertRowid
          );

          return {
            ok: true,
            balance: wallet(db, uid),

            wager: db.prepare(`
              SELECT *
              FROM pb_futures_wagers
              WHERE id = ?
            `).get(r.lastInsertRowid)
          };
        }).immediate();
      })
    )
  );

  // ========================================
  // ADMIN MARKET CONFIGURATION
  // ========================================

  app.post(
    '/api/admin/futures/config',
    login,
    admin,
    protect,
    wrap(req =>
      dbCall(db => {
        const season = seasonOf(req);
        const b = req.body || {};

        const max = Number(b.max_stake);

        if (
          !Number.isSafeInteger(max) ||
          max < 1 ||
          max > 10000
        ) {
          throw Error(
            'Maximum stake must be 1–10000'
          );
        }

        const r = db.prepare(`
          UPDATE pb_futures_seasons
          SET paused = ?,
              max_stake = ?
          WHERE season = ?
            AND settled_ts IS NULL
        `).run(
          b.paused === true ? 1 : 0,
          max,
          season
        );

        if (!r.changes) {
          throw Error('No configurable season');
        }

        return {
          ok: true
        };
      })
    )
  );

  // ========================================
  // AUTOMATIC SCHEDULE AND SETTLEMENT POLLER
  // ========================================

  const tick = () => {
    try {
      dbCall(db => {
        const yr =
          new Date().getUTCFullYear();

        // Check both the current and upcoming seasons.

        for (const season of [yr, yr + 1]) {
          discover(db, season);
        }

        const unsettled = db.prepare(`
          SELECT *
          FROM pb_futures_seasons
          WHERE settled_ts IS NULL
        `).all();

        for (const s of unsettled) {
          settle(db, s);
        }
      });
    } catch (e) {
      console.error(
        '[futures poll]',
        e.message
      );
    }
  };

  // Check the synchronized schedule every minute.

  setInterval(tick, 60000).unref();

  // Run shortly after the server starts.

  setTimeout(tick, 1500).unref();
}

module.exports = mount;

module.exports.init = init;
module.exports.discover = discover;
module.exports.settle = settle;
module.exports.state = state;
