(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.CronCore = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MONTH_NAMES = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const WEEKDAY_NAMES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const WEEKDAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const MONTH_NAME_TO_NUM = Object.fromEntries(MONTH_NAMES.map((name, index) => [name, index + 1]));
  const DOW_NAME_TO_JS = Object.fromEntries(WEEKDAY_NAMES.map((name, index) => [name, index]));
  const QUARTZ_ONLY_RE = /[?LW#]/i;

  const FIELD_SPECS = {
    second: { min: 0, max: 59 },
    minute: { min: 0, max: 59 },
    hour: { min: 0, max: 23 },
    dayOfMonth: { min: 1, max: 31 },
    month: { min: 1, max: 12 },
    dayOfWeek: { min: 0, max: 7 },
    year: { min: 1970, max: 2099 },
  };

  function pad(value) {
    return String(value).padStart(2, '0');
  }

  function cloneDate(date) {
    return new Date(date.getTime());
  }

  function daysInMonth(year, monthIndex) {
    return new Date(year, monthIndex + 1, 0).getDate();
  }

  function detectFamily(expression, forcedFamily) {
    if (forcedFamily && forcedFamily !== 'auto') {
      return forcedFamily;
    }
    const parts = expression.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 5) {
      return 'cron';
    }
    if (parts.length === 7) {
      return 'quartz';
    }
    if (parts.length === 6 && QUARTZ_ONLY_RE.test(expression)) {
      return 'quartz';
    }
    return 'cron';
  }

  function getFieldOrder(family, fieldCount) {
    if (family === 'cron' && fieldCount === 5) {
      return ['minute', 'hour', 'dayOfMonth', 'month', 'dayOfWeek'];
    }
    if (fieldCount === 6) {
      return ['second', 'minute', 'hour', 'dayOfMonth', 'month', 'dayOfWeek'];
    }
    if (family === 'quartz' && fieldCount === 7) {
      return ['second', 'minute', 'hour', 'dayOfMonth', 'month', 'dayOfWeek', 'year'];
    }
    return null;
  }

  function parseCronExpression(expression, forcedFamily) {
    const text = String(expression || '').trim().replace(/\s+/g, ' ');
    const parts = text ? text.split(' ') : [];
    const family = detectFamily(text, forcedFamily || 'auto');
    const fieldCount = parts.length;
    const errors = [];
    const warnings = [];

    if (!text) {
      return {
        valid: false,
        family,
        fieldCount,
        normalized: '',
        fields: defaultParsedFields(),
        errors: ['Expression is empty.'],
        warnings,
      };
    }

    if (family === 'cron' && ![5, 6].includes(fieldCount)) {
      errors.push('Cron expressions must use 5 fields or extended 6 fields with seconds.');
    }
    if (family === 'quartz' && ![6, 7].includes(fieldCount)) {
      errors.push('Quartz expressions must use 6 or 7 fields.');
    }

    const order = getFieldOrder(family, fieldCount);
    if (!order) {
      return {
        valid: false,
        family,
        fieldCount,
        normalized: text,
        fields: defaultParsedFields(),
        errors,
        warnings,
      };
    }

    const fields = defaultParsedFields();
    for (let index = 0; index < order.length; index += 1) {
      const fieldName = order[index];
      const parsedField = parseField(fieldName, parts[index], family);
      fields[fieldName] = parsedField;
      parsedField.errors.forEach(error => errors.push(`${fieldName}: ${error}`));
    }

    if (family === 'cron' && fieldCount === 5) {
      fields.second = { raw: '0', kind: 'value', value: 0, text: '0', errors: [], warnings: [] };
      fields.year = { raw: '*', kind: 'any', errors: [], warnings: [] };
    }
    if (family === 'cron' && fieldCount === 6) {
      fields.year = { raw: '*', kind: 'any', errors: [], warnings: [] };
    }
    if (family === 'quartz' && fieldCount === 6) {
      fields.year = { raw: '*', kind: 'any', errors: [], warnings: [] };
    }

    if (family === 'cron') {
      if (usesQuartzOnly(fields)) {
        errors.push('Quartz-only tokens are not allowed in cron mode.');
      }
      if (isCronFieldRestricted(fields.dayOfMonth) && isCronFieldRestricted(fields.dayOfWeek)) {
        warnings.push('Standard cron often treats day-of-month and day-of-week as OR when both are restricted.');
      }
    }

    if (family === 'quartz') {
      const dayOfMonthConcrete = isQuartzConcrete(fields.dayOfMonth);
      const dayOfWeekConcrete = isQuartzConcrete(fields.dayOfWeek);
      if (dayOfMonthConcrete && dayOfWeekConcrete) {
        errors.push('Quartz day-of-month and day-of-week cannot both be concrete; one side must use ?.');
      }
      if (fieldCount === 6) {
        warnings.push('Quartz year field omitted; scheduler support may vary.');
      }
    }

    return {
      valid: errors.length === 0,
      family,
      fieldCount,
      normalized: parts.join(' '),
      fields,
      errors,
      warnings,
    };
  }

  function defaultParsedFields() {
    return {
      second: { raw: '*', kind: 'any', errors: [], warnings: [] },
      minute: { raw: '*', kind: 'any', errors: [], warnings: [] },
      hour: { raw: '*', kind: 'any', errors: [], warnings: [] },
      dayOfMonth: { raw: '*', kind: 'any', errors: [], warnings: [] },
      month: { raw: '*', kind: 'any', errors: [], warnings: [] },
      dayOfWeek: { raw: '*', kind: 'any', errors: [], warnings: [] },
      year: { raw: '*', kind: 'any', errors: [], warnings: [] },
    };
  }

  function usesQuartzOnly(fields) {
    return ['dayOfMonth', 'dayOfWeek'].some(name => {
      const raw = fields[name] && fields[name].raw ? String(fields[name].raw) : '';
      return /[?LW#]/i.test(raw);
    });
  }

  function isCronFieldRestricted(field) {
    return field && !['any'].includes(field.kind);
  }

  function isQuartzConcrete(field) {
    return field && !['any', 'unspecified'].includes(field.kind);
  }

  function parseField(fieldName, rawValue, family) {
    const raw = String(rawValue || '').trim().toUpperCase();
    const field = { raw, kind: 'raw', errors: [], warnings: [] };

    if (!raw) {
      field.errors.push('Field is empty.');
      return field;
    }

    if (raw.includes(',')) {
      const parts = raw.split(',').map(item => item.trim()).filter(Boolean);
      if (!parts.length) {
        field.errors.push('List is empty.');
        return field;
      }
      const items = parts.map(part => parseField(fieldName, part, family));
      items.forEach(item => item.errors.forEach(error => field.errors.push(error)));
      field.kind = 'list';
      field.items = items;
      return field;
    }

    if (raw === '*') {
      field.kind = 'any';
      return field;
    }

    if (raw === '?') {
      if (family !== 'quartz' || !['dayOfMonth', 'dayOfWeek'].includes(fieldName)) {
        field.errors.push('? is only legal for Quartz day-of-month or day-of-week.');
      }
      field.kind = 'unspecified';
      return field;
    }

    if (fieldName === 'dayOfMonth') {
      const lastDayMatch = raw.match(/^L-(\d+)$/);
      if (lastDayMatch) {
        field.kind = 'lastOffset';
        field.offset = Number(lastDayMatch[1]);
        return field;
      }
      if (raw === 'L') {
        field.kind = 'lastDay';
        return field;
      }
      const nearestWeekdayMatch = raw.match(/^(\d{1,2})W$/);
      if (nearestWeekdayMatch) {
        const day = Number(nearestWeekdayMatch[1]);
        validateSimpleRange(field, day, FIELD_SPECS.dayOfMonth.min, FIELD_SPECS.dayOfMonth.max, 'nearest weekday day');
        field.kind = 'nearestWeekday';
        field.day = day;
        return field;
      }
    }

    if (fieldName === 'dayOfWeek') {
      const lastWeekdayMatch = raw.match(/^([A-Z]{3}|\d{1,2})L$/);
      if (lastWeekdayMatch) {
        field.kind = 'lastWeekday';
        field.weekday = parseWeekdayToken(lastWeekdayMatch[1], family, field);
        return field;
      }
      const nthWeekdayMatch = raw.match(/^([A-Z]{3}|\d{1,2})#(\d)$/);
      if (nthWeekdayMatch) {
        field.kind = 'nthWeekday';
        field.weekday = parseWeekdayToken(nthWeekdayMatch[1], family, field);
        field.nth = Number(nthWeekdayMatch[2]);
        if (field.nth < 1 || field.nth > 5) {
          field.errors.push('Nth weekday must be between 1 and 5.');
        }
        return field;
      }
      if (raw === 'L') {
        field.errors.push('Bare L is not supported for day-of-week; use like 6L or FRI#3.');
        return field;
      }
    }

    const stepMatch = raw.match(/^(.+)\/(\d+)$/);
    if (stepMatch) {
      const base = stepMatch[1];
      const step = Number(stepMatch[2]);
      if (step < 1) {
        field.errors.push('Step must be greater than 0.');
      }
      const baseField = parseField(fieldName, base, family);
      if (['list', 'nearestWeekday', 'lastDay', 'lastOffset', 'nthWeekday', 'lastWeekday', 'unspecified'].includes(baseField.kind)) {
        field.errors.push('Step base is not supported for this token.');
      }
      baseField.errors.forEach(error => field.errors.push(error));
      field.kind = 'step';
      field.base = baseField;
      field.step = step;
      return field;
    }

    const rangeMatch = raw.match(/^([A-Z]{3}|\d+)-([A-Z]{3}|\d+)$/);
    if (rangeMatch) {
      field.kind = 'range';
      field.start = parseSimpleValue(fieldName, rangeMatch[1], family, field);
      field.end = parseSimpleValue(fieldName, rangeMatch[2], family, field);
      if (field.start != null && field.end != null && field.start > field.end) {
        field.errors.push('Range start cannot be greater than end.');
      }
      return field;
    }

    const value = parseSimpleValue(fieldName, raw, family, field);
    if (value != null) {
      field.kind = 'value';
      field.value = value;
      field.text = raw;
      return field;
    }

    field.errors.push(`Unsupported token "${raw}".`);
    return field;
  }

  function validateSimpleRange(field, value, min, max, label) {
    if (value < min || value > max) {
      field.errors.push(`${label} must be between ${min} and ${max}.`);
    }
  }

  function parseSimpleValue(fieldName, token, family, field) {
    if (fieldName === 'month') {
      const month = MONTH_NAME_TO_NUM[token];
      if (month) {
        return month;
      }
    }

    if (fieldName === 'dayOfWeek') {
      const weekday = parseWeekdayToken(token, family, field, true);
      if (weekday != null) {
        return weekday;
      }
      return null;
    }

    const num = Number(token);
    if (!Number.isInteger(num)) {
      return null;
    }
    const spec = FIELD_SPECS[fieldName];
    if (spec && (num < spec.min || num > spec.max || (fieldName === 'dayOfWeek' && family === 'quartz' && num === 0))) {
      field.errors.push(`Value ${token} is outside the allowed range for ${fieldName}.`);
      return null;
    }
    return num;
  }

  function parseWeekdayToken(token, family, field, allowSimple) {
    if (DOW_NAME_TO_JS[token] != null) {
      return DOW_NAME_TO_JS[token];
    }
    const num = Number(token);
    if (!Number.isInteger(num)) {
      return allowSimple ? null : undefined;
    }
    if (family === 'quartz') {
      if (num < 1 || num > 7) {
        field.errors.push(`Quartz day-of-week value ${token} must be between 1 and 7.`);
        return null;
      }
      return num % 7;
    }
    if (num < 0 || num > 7) {
      field.errors.push(`Cron day-of-week value ${token} must be between 0 and 7.`);
      return null;
    }
    return num % 7;
  }

  function expandFieldValues(fieldName, field, family) {
    const spec = FIELD_SPECS[fieldName];
    if (!field || !spec) {
      return null;
    }
    switch (field.kind) {
      case 'any':
        return buildRange(spec.min, spec.max, 1, fieldName === 'dayOfWeek' ? family === 'quartz' ? 1 : 0 : spec.min, fieldName);
      case 'value':
        return [field.value];
      case 'range':
        return buildRange(field.start, field.end, 1, spec.min, fieldName);
      case 'step':
        return expandStepValues(fieldName, field, family);
      case 'list':
        return uniqueSorted([].concat(...field.items.map(item => expandFieldValues(fieldName, item, family) || [])));
      default:
        return null;
    }
  }

  function buildRange(start, end, step, min, fieldName) {
    const values = [];
    const actualStart = start === '*' ? min : start;
    for (let value = actualStart; value <= end; value += step) {
      values.push(fieldName === 'dayOfWeek' ? value % 7 : value);
    }
    return uniqueSorted(values);
  }

  function expandStepValues(fieldName, field, family) {
    const spec = FIELD_SPECS[fieldName];
    const base = field.base;
    if (base.kind === 'any') {
      return buildRange(spec.min, spec.max, field.step, spec.min, fieldName);
    }
    if (base.kind === 'value') {
      return buildRange(base.value, spec.max, field.step, spec.min, fieldName);
    }
    if (base.kind === 'range') {
      return buildRange(base.start, base.end, field.step, spec.min, fieldName);
    }
    return expandFieldValues(fieldName, { kind: 'raw' }, family);
  }

  function uniqueSorted(values) {
    return Array.from(new Set(values)).sort((a, b) => a - b);
  }

  function compileMatchers(parsed) {
    return {
      second: expandFieldValues('second', parsed.fields.second, parsed.family) || [0],
      minute: expandFieldValues('minute', parsed.fields.minute, parsed.family) || [0],
      hour: expandFieldValues('hour', parsed.fields.hour, parsed.family) || [0],
      month: expandFieldValues('month', parsed.fields.month, parsed.family) || buildRange(1, 12, 1, 1, 'month'),
      year: parsed.fieldCount === 7
        ? (expandFieldValues('year', parsed.fields.year, parsed.family) || buildRange(1970, 2099, 1, 1970, 'year'))
        : buildRange(1970, 2099, 1, 1970, 'year'),
      dayOfMonth: buildDayOfMonthMatcher(parsed.fields.dayOfMonth),
      dayOfWeek: buildDayOfWeekMatcher(parsed.fields.dayOfWeek, parsed.family),
    };
  }

  function buildDayOfMonthMatcher(field) {
    const simpleValues = expandFieldValues('dayOfMonth', field, 'cron');
    if (simpleValues) {
      const set = new Set(simpleValues);
      return date => set.has(date.getDate());
    }
    if (!field || field.kind === 'unspecified' || field.kind === 'any') {
      return () => true;
    }
    if (field.kind === 'lastDay') {
      return date => date.getDate() === daysInMonth(date.getFullYear(), date.getMonth());
    }
    if (field.kind === 'lastOffset') {
      return date => date.getDate() === daysInMonth(date.getFullYear(), date.getMonth()) - field.offset;
    }
    if (field.kind === 'nearestWeekday') {
      return date => date.getDate() === nearestWeekday(date.getFullYear(), date.getMonth(), field.day);
    }
    return () => false;
  }

  function buildDayOfWeekMatcher(field, family) {
    const simpleValues = expandFieldValues('dayOfWeek', field, family);
    if (simpleValues) {
      const set = new Set(simpleValues.map(value => value % 7));
      return date => set.has(date.getDay());
    }
    if (!field || field.kind === 'unspecified' || field.kind === 'any') {
      return () => true;
    }
    if (field.kind === 'lastWeekday') {
      return date => date.getDay() === field.weekday && date.getMonth() !== new Date(date.getFullYear(), date.getMonth(), date.getDate() + 7).getMonth();
    }
    if (field.kind === 'nthWeekday') {
      return date => {
        if (date.getDay() !== field.weekday) {
          return false;
        }
        return Math.ceil(date.getDate() / 7) === field.nth;
      };
    }
    return () => false;
  }

  function nearestWeekday(year, monthIndex, targetDay) {
    const maxDay = daysInMonth(year, monthIndex);
    const safeDay = Math.min(targetDay, maxDay);
    const date = new Date(year, monthIndex, safeDay);
    const day = date.getDay();
    if (day >= 1 && day <= 5) {
      return safeDay;
    }
    if (day === 6) {
      return safeDay === 1 ? 3 : safeDay - 1;
    }
    return safeDay === maxDay ? safeDay - 2 : safeDay + 1;
  }

  function nextRuns(expressionOrParsed, options) {
    const opts = options || {};
    const parsed = typeof expressionOrParsed === 'string'
      ? parseCronExpression(expressionOrParsed, opts.family || 'auto')
      : expressionOrParsed;
    if (!parsed.valid) {
      throw new Error(parsed.errors.join(' '));
    }

    const count = opts.count || 10;
    const from = opts.from ? cloneDate(opts.from) : new Date();
    from.setMilliseconds(0);
    const matchers = compileMatchers(parsed);
    const results = [];
    const horizon = new Date(from.getTime());
    horizon.setFullYear(horizon.getFullYear() + 8);
    let cursor = new Date(from.getTime() + 1000);
    let iterations = 0;

    while (results.length < count && cursor <= horizon && iterations < 200000) {
      iterations += 1;

      if (!matchYear(cursor, matchers.year)) {
        jumpToNextYear(cursor, matchers.year);
        continue;
      }
      if (!matchMonth(cursor, matchers.month)) {
        jumpToNextMonth(cursor, matchers.month);
        continue;
      }
      if (!matchDay(cursor, parsed, matchers)) {
        cursor.setDate(cursor.getDate() + 1);
        cursor.setHours(0, 0, 0, 0);
        continue;
      }
      if (!matchTimeUnit(cursor.getHours(), matchers.hour)) {
        jumpToNextHour(cursor, matchers.hour);
        continue;
      }
      if (!matchTimeUnit(cursor.getMinutes(), matchers.minute)) {
        jumpToNextMinute(cursor, matchers.minute);
        continue;
      }
      if (!matchTimeUnit(cursor.getSeconds(), matchers.second)) {
        jumpToNextSecond(cursor, matchers.second);
        continue;
      }

      results.push({
        date: cloneDate(cursor),
        label: formatLocalDateTime(cursor),
        weekday: WEEKDAY_CN[cursor.getDay()],
        relative: relativeFrom(from, cursor),
      });
      cursor = new Date(cursor.getTime() + 1000);
    }

    return results;
  }

  function matchYear(date, allowed) {
    return allowed.includes(date.getFullYear());
  }

  function matchMonth(date, allowed) {
    return allowed.includes(date.getMonth() + 1);
  }

  function matchDay(date, parsed, matchers) {
    const domField = parsed.fields.dayOfMonth;
    const dowField = parsed.fields.dayOfWeek;
    const domMatch = matchers.dayOfMonth(date);
    const dowMatch = matchers.dayOfWeek(date);

    if (parsed.family === 'quartz') {
      if (domField.kind === 'unspecified') {
        return dowMatch;
      }
      if (dowField.kind === 'unspecified') {
        return domMatch;
      }
      return domMatch && dowMatch;
    }

    const domRestricted = isCronFieldRestricted(domField);
    const dowRestricted = isCronFieldRestricted(dowField);
    if (domRestricted && dowRestricted) {
      return domMatch || dowMatch;
    }
    if (domRestricted) {
      return domMatch;
    }
    if (dowRestricted) {
      return dowMatch;
    }
    return true;
  }

  function matchTimeUnit(value, allowed) {
    return allowed.includes(value);
  }

  function nextAllowed(allowed, current) {
    for (let index = 0; index < allowed.length; index += 1) {
      if (allowed[index] >= current) {
        return allowed[index];
      }
    }
    return null;
  }

  function jumpToNextYear(date, allowed) {
    const next = nextAllowed(allowed, date.getFullYear() + 1);
    if (next == null) {
      date.setFullYear(date.getFullYear() + 100);
      return;
    }
    date.setFullYear(next, 0, 1);
    date.setHours(0, 0, 0, 0);
  }

  function jumpToNextMonth(date, allowed) {
    const current = date.getMonth() + 1;
    const next = nextAllowed(allowed, current);
    if (next != null && next > current) {
      date.setMonth(next - 1, 1);
      date.setHours(0, 0, 0, 0);
      return;
    }
    const nextYear = date.getFullYear() + 1;
    date.setFullYear(nextYear, allowed[0] - 1, 1);
    date.setHours(0, 0, 0, 0);
  }

  function jumpToNextHour(date, allowed) {
    const current = date.getHours();
    const next = nextAllowed(allowed, current);
    if (next != null && next > current) {
      date.setHours(next, 0, 0, 0);
      return;
    }
    date.setDate(date.getDate() + 1);
    date.setHours(allowed[0], 0, 0, 0);
  }

  function jumpToNextMinute(date, allowed) {
    const current = date.getMinutes();
    const next = nextAllowed(allowed, current);
    if (next != null && next > current) {
      date.setMinutes(next, 0, 0);
      return;
    }
    date.setHours(date.getHours() + 1, allowed[0], 0, 0);
  }

  function jumpToNextSecond(date, allowed) {
    const current = date.getSeconds();
    const next = nextAllowed(allowed, current);
    if (next != null && next > current) {
      date.setSeconds(next, 0);
      return;
    }
    date.setMinutes(date.getMinutes() + 1, 0, 0);
    date.setSeconds(allowed[0], 0);
  }

  function formatLocalDateTime(date) {
    return [
      date.getFullYear(),
      pad(date.getMonth() + 1),
      pad(date.getDate()),
    ].join('-') + ' ' + [
      pad(date.getHours()),
      pad(date.getMinutes()),
      pad(date.getSeconds()),
    ].join(':');
  }

  function relativeFrom(start, end) {
    const seconds = Math.max(0, Math.round((end.getTime() - start.getTime()) / 1000));
    if (seconds < 60) {
      return `${seconds} 秒后`;
    }
    if (seconds < 3600) {
      return `${Math.floor(seconds / 60)} 分钟后`;
    }
    if (seconds < 86400) {
      return `${Math.floor(seconds / 3600)} 小时后`;
    }
    return `${Math.floor(seconds / 86400)} 天后`;
  }

  function describeExpression(parsed) {
    if (!parsed || !parsed.valid) {
      return '';
    }
    const time = formatTime(parsed);
    const minute = parsed.fields.minute;
    const hour = parsed.fields.hour;
    const month = parsed.fields.month;
    const dayOfMonth = parsed.fields.dayOfMonth;
    const dayOfWeek = parsed.fields.dayOfWeek;

    if (minute.kind === 'step' && minute.base.kind === 'any' && hour.kind === 'any' && dayOfMonth.kind === 'any' && month.kind === 'any' && dayOfWeek.kind === 'any') {
      return `每 ${minute.step} 分钟执行一次`;
    }
    if (dayOfMonth.kind === 'lastDay' && month.kind === 'any' && ['unspecified', 'any'].includes(dayOfWeek.kind)) {
      return `每月最后一天 ${time} 执行`;
    }
    if (dayOfMonth.kind === 'nearestWeekday' && ['unspecified', 'any'].includes(dayOfWeek.kind)) {
      return `每月最接近 ${dayOfMonth.day} 日的工作日 ${time} 执行`;
    }
    if (dayOfWeek.kind === 'nthWeekday' && ['unspecified', 'any'].includes(dayOfMonth.kind)) {
      return `每月第 ${dayOfWeek.nth} 个${WEEKDAY_CN[dayOfWeek.weekday]} ${time} 执行`;
    }
    if (dayOfWeek.kind === 'range' && ['unspecified', 'any'].includes(dayOfMonth.kind) && month.kind === 'any') {
      return `每${weekdayRangeLabel(dayOfWeek.start, dayOfWeek.end)} ${time} 执行`;
    }
    return genericDescription(parsed, time);
  }

  function formatTime(parsed) {
    const second = parsed.fields.second.kind === 'value' ? parsed.fields.second.value : 0;
    const minute = parsed.fields.minute.kind === 'value' ? parsed.fields.minute.value : 0;
    const hour = parsed.fields.hour.kind === 'value' ? parsed.fields.hour.value : 0;
    return `${pad(hour)}:${pad(minute)}:${pad(second)}`;
  }

  function weekdayRangeLabel(start, end) {
    return `${WEEKDAY_CN[start]}至${WEEKDAY_CN[end]}`;
  }

  function genericDescription(parsed, time) {
    const parts = [];
    parts.push(`时间 ${time}`);
    parts.push(`日 ${parsed.fields.dayOfMonth.raw}`);
    parts.push(`月 ${parsed.fields.month.raw}`);
    parts.push(`周 ${parsed.fields.dayOfWeek.raw}`);
    if (parsed.fieldCount === 7) {
      parts.push(`年 ${parsed.fields.year.raw}`);
    }
    return `按表达式执行：${parts.join(' / ')}`;
  }

  function composeExpression(state) {
    const family = state.family || 'cron';
    const fieldCount = Number(state.fieldCount || (family === 'quartz' ? 6 : 5));
    const order = getFieldOrder(family, fieldCount);
    if (!order) {
      throw new Error('Unsupported family and fieldCount combination.');
    }
    return order.map(fieldName => composeField(state.fields[fieldName], fieldName, family)).join(' ');
  }

  function composeField(fieldState, fieldName, family) {
    const field = fieldState || { kind: 'any' };
    switch (field.kind) {
      case 'any':
        return '*';
      case 'unspecified':
        return '?';
      case 'value':
        return String(field.value).toUpperCase();
      case 'list':
        return String(field.values || field.value || '').toUpperCase().split(/\s*,\s*/).filter(Boolean).join(',');
      case 'range':
        return `${String(field.start).toUpperCase()}-${String(field.end).toUpperCase()}`;
      case 'step':
        return `${String(field.start || '*').toUpperCase()}/${String(field.step).toUpperCase()}`;
      case 'lastDay':
        return 'L';
      case 'nearestWeekday':
        return `${field.day}W`;
      case 'nthWeekday':
        return `${String(field.weekday).toUpperCase()}#${field.nth}`;
      case 'lastWeekday':
        return `${String(field.weekday).toUpperCase()}L`;
      case 'raw':
        return String(field.raw || '*').toUpperCase();
      default:
        if (family === 'cron' && fieldName === 'second' && !fieldState) {
          return '0';
        }
        return '*';
    }
  }

  function parseFieldToGenerator(field, fieldName) {
    if (!field) {
      return { type: 'any' };
    }
    switch (field.kind) {
      case 'any':
        return { type: 'any' };
      case 'unspecified':
        return { type: 'unspecified' };
      case 'value':
        return { type: 'value', value: field.text || field.value };
      case 'range':
        return { type: 'range', start: displayValue(fieldName, field.start), end: displayValue(fieldName, field.end) };
      case 'step':
        if (!field.base || !['any', 'value', 'range'].includes(field.base.kind)) {
          return { type: 'raw', raw: field.raw };
        }
        return {
          type: 'step',
          start: field.base.kind === 'any' ? '*' : (
            field.base.kind === 'range'
              ? `${displayValue(fieldName, field.base.start)}-${displayValue(fieldName, field.base.end)}`
              : displayValue(fieldName, field.base.value)
          ),
          step: field.step,
        };
      case 'list':
        if (field.items.some(item => !['value', 'range'].includes(item.kind))) {
          return { type: 'raw', raw: field.raw };
        }
        return {
          type: 'list',
          values: field.items.map(item => (
            item.kind === 'value'
              ? displayValue(fieldName, item.value)
              : `${displayValue(fieldName, item.start)}-${displayValue(fieldName, item.end)}`
          )).join(','),
        };
      case 'lastDay':
        return { type: 'lastDay' };
      case 'nearestWeekday':
        return { type: 'nearestWeekday', day: field.day };
      case 'nthWeekday':
        return { type: 'nthWeekday', weekday: displayValue(fieldName, field.weekday), nth: field.nth };
      case 'lastWeekday':
        return { type: 'lastWeekday', weekday: displayValue(fieldName, field.weekday) };
      default:
        return { type: 'raw', raw: field.raw };
    }
  }

  function displayValue(fieldName, value) {
    if (fieldName === 'month') {
      return MONTH_NAMES[value - 1] || String(value);
    }
    if (fieldName === 'dayOfWeek') {
      return WEEKDAY_NAMES[value] || String(value);
    }
    return String(value);
  }

  return {
    MONTH_NAMES,
    WEEKDAY_NAMES,
    WEEKDAY_CN,
    parseCronExpression,
    describeExpression,
    nextRuns,
    composeExpression,
    parseFieldToGenerator,
    formatLocalDateTime,
  };
});
