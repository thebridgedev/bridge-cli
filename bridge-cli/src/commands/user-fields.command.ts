import type { Command } from 'commander';
import { signInSettings, userFields, type BuiltInField, type FieldAsked, type OwnField, type OwnFieldType, type UserFields, type UserFieldsChange } from '../api/settings.js';
import type { BridgeClient } from '../client.js';
import { CliError, decisionNeeded } from '../core/errors.js';
import { action, type Context, type Deps } from './context.js';

/**
 * The app's user fields and what its people sign in with, from the terminal:
 * `bridge auth user-fields list|add|set|remove` and `bridge auth sign-in-with`. The same routes as the dashboard's Authentication ›
 * Sign-up, so the same checks. A table by default; `--json` gives the usual `{ success, data }` envelope for scripts and agents.
 */

const ASKED: readonly FieldAsked[] = ['off', 'optional', 'required'];
/** The types as the CLI takes them, and Accounts' names: `whole-number` is integer, `yes-no` boolean, `pattern` regex. */
const TYPES: Readonly<Record<string, OwnFieldType>> = {
  text: 'text',
  number: 'number',
  integer: 'integer',
  'whole-number': 'integer',
  email: 'email',
  phone: 'phone',
  boolean: 'boolean',
  'yes-no': 'boolean',
  regex: 'regex',
  pattern: 'regex',
};
const TYPE_WORDS: Readonly<Record<OwnFieldType, string>> = { text: 'text', number: 'number', integer: 'whole number', email: 'email', phone: 'phone', boolean: 'yes/no', regex: 'pattern' };
const BUILT_IN: readonly { readonly key: BuiltInField; readonly name: string; readonly type: OwnFieldType }[] = [
  { key: 'firstName', name: 'First name', type: 'text' },
  { key: 'lastName', name: 'Last name', type: 'text' },
  { key: 'username', name: 'Username', type: 'text' },
  { key: 'phoneNumber', name: 'Phone number', type: 'phone' },
];
const TYPE_HELP = 'text, number, whole-number, email, phone, yes-no or pattern';

/** A field's key from its name, as the dashboard makes it: "Company size" is companySize. */
export function keyOf(name: string): string {
  return name
    .trim()
    .replace(/[^A-Za-z0-9]+(.)?/g, (_, next: string | undefined) => (next ?? '').toUpperCase())
    .replace(/^./, (first) => first.toLowerCase());
}

/** Rows as aligned columns under their headings, two spaces apart; the last column is never padded. */
export function table(headings: readonly string[], rows: readonly (readonly string[])[]): string {
  const widths = headings.map((heading, at) => Math.max(heading.length, ...rows.map((row) => (row[at] ?? '').length)));
  const line = (cells: readonly string[]) => cells.map((cell, at) => (at === cells.length - 1 ? cell : cell.padEnd(widths[at] as number))).join('  ').trimEnd();
  return [line(headings), ...rows.map(line)].join('\n');
}

interface FieldView {
  readonly key: string;
  readonly name: string;
  readonly kind: 'built-in' | 'own';
  readonly type: OwnFieldType;
  readonly pattern?: string;
  readonly atSignUp: FieldAsked;
}

/** What the commands answer: what people sign in with, and every field in the order the sign-up form asks them. */
function viewOf(fields: UserFields, signInWith: 'email' | 'username') {
  const list: FieldView[] = [
    { key: 'email', name: 'Email', kind: 'built-in', type: 'email', atSignUp: 'required' },
    ...BUILT_IN.map(({ key, name, type }): FieldView => ({ key, name, kind: 'built-in', type, atSignUp: fields.builtIn[key] })),
    ...fields.own.map((field): FieldView => ({ key: field.label, name: field.userLabel ?? field.label, kind: 'own', type: field.type, ...(field.regex === null ? {} : { pattern: field.regex }), atSignUp: field.signUp })),
  ];
  return {
    signInWith,
    fields: list,
    ...(signInWith === 'username' && fields.builtIn.username === 'off' ? { warning: 'People sign in with a username, but sign-up does not ask for one: new people cannot sign in. Run `bridge auth user-fields set username --at-sign-up required`.' } : {}),
  };
}

/** The view as a person reads it. */
function report(view: ReturnType<typeof viewOf>, said?: string): string {
  const rows = view.fields.map((field) => [field.key, field.name, field.pattern === undefined ? TYPE_WORDS[field.type] : `pattern ${field.pattern}`, field.key === 'email' ? 'required (always)' : field.atSignUp]);
  return [
    ...(said === undefined ? [] : [said, '']),
    `Users sign in with: ${view.signInWith}${view.signInWith === 'username' ? ' (codes, password resets and invites still go to their email)' : ''}`,
    '',
    table(['FIELD', 'NAME', 'TYPE', 'AT SIGN-UP'], rows),
    ...(view.warning === undefined ? [] : ['', `Warning: ${view.warning}`]),
    '',
  ].join('\n');
}

/** Either the table or the envelope. */
function show(ctx: Context, json: boolean | undefined, view: ReturnType<typeof viewOf>, said?: string, extra: Record<string, unknown> = {}): void {
  if (json === true) ctx.io.result({ ...extra, ...view });
  else ctx.io.text(report(view, said));
}

const OLDER_SERVER = new CliError('not-offered', 'This Bridge server has no user fields yet.', { hint: 'They come with a newer Bridge. Nothing was changed.' });

async function read(c: BridgeClient, appId: string): Promise<UserFields> {
  try {
    return await userFields.get(c, appId);
  } catch (error) {
    if (error instanceof CliError && error.kind === 'not-found') throw OLDER_SERVER;
    throw error;
  }
}
async function signInWithOf(c: BridgeClient, appId: string): Promise<'email' | 'username'> {
  return (await signInSettings.get(c, appId)).signInWith === 'username' ? 'username' : 'email';
}

/** A field named by its key or its name, in any case: built in, one of the app's own, or email. */
function find(fields: UserFields, named: string): { builtIn: BuiltInField } | { own: OwnField } | { email: true } | null {
  const wanted = named.trim().toLowerCase();
  const squeezed = wanted.replace(/[\s_-]+/g, '');
  if (wanted === 'email') return { email: true };
  const builtIn = BUILT_IN.find((each) => each.key.toLowerCase() === squeezed || each.name.toLowerCase().replace(/\s+/g, '') === squeezed || (each.key === 'phoneNumber' && squeezed === 'phone'));
  if (builtIn !== undefined) return { builtIn: builtIn.key };
  const own = fields.own.find((each) => each.label.toLowerCase() === wanted || (each.userLabel ?? '').toLowerCase() === wanted || each.label.toLowerCase() === keyOf(named).toLowerCase());
  return own === undefined ? null : { own };
}
const notFound = (named: string) => new CliError('not-found', `The app has no user field "${named}". Nothing was changed.`, { hint: '`bridge auth user-fields` lists the fields by key and name.' });

function typeOf(input: string): OwnFieldType {
  const type = TYPES[input.trim().toLowerCase()];
  if (type === undefined) throw new CliError('invalid', `"${input}" is not a field type. Nothing was changed.`, { hint: `Use ${TYPE_HELP}.` });
  return type;
}
function askedOf(input: string): FieldAsked {
  const asked = input.trim().toLowerCase() as FieldAsked;
  if (!ASKED.includes(asked)) throw new CliError('invalid', `"${input}" is not how sign-up asks a field. Nothing was changed.`, { hint: 'Use off, optional or required.' });
  return asked;
}
function patternOf(pattern: string | undefined): string {
  if (pattern === undefined || pattern.trim() === '') throw new CliError('invalid', 'A pattern field needs its pattern. Nothing was changed.', { hint: 'Add --pattern <regex>, the regular expression a value must match, e.g. --pattern "^C[0-9]{4}$".' });
  try {
    new RegExp(pattern);
  } catch {
    throw new CliError('invalid', `"${pattern}" is not a regular expression. Nothing was changed.`, { hint: 'Correct the pattern and run the command again.' });
  }
  return pattern;
}

/** The app's own fields as Accounts takes them back: the whole list. */
const asSaved = (own: readonly OwnField[]): NonNullable<UserFieldsChange['own']> =>
  own.map((field) => ({ label: field.label, ...(field.userLabel === null ? {} : { userLabel: field.userLabel }), type: field.type, ...(field.type === 'regex' && field.regex !== null ? { regex: field.regex } : {}), signUp: field.signUp }));

const JSON_HELP = 'Print the result as JSON ({ success, data }) instead of a table';

export function registerUserFieldsCommands(program: Command, deps: Deps): void {
  const auth = program.commands.find((each) => each.name() === 'auth') as Command;
  const fields = auth
    .command('user-fields')
    .description("The app's user fields: what the sign-up form asks besides email and password (always required), each off, optional or required. The same list as the dashboard's Authentication › Sign-up");

  fields
    .command('list', { isDefault: true })
    .description('List the fields and what people sign in with')
    .option('--json', JSON_HELP)
    .action(
      action(deps, async (ctx, opts: { json?: boolean }) => {
        const { c, appId } = await ctx.forApp();
        const [found, signInWith] = await Promise.all([read(c, appId), signInWithOf(c, appId)]);
        show(ctx, opts.json, viewOf(found, signInWith));
      }),
    );

  fields
    .command('add <name>')
    .description('Add one of the app\'s own fields. Its key (what values are stored by) is made from the name, "Company size" is companySize, and stays when it is renamed')
    .option('--type <type>', `What it holds: ${TYPE_HELP}`)
    .option('--at-sign-up <asked>', 'How the sign-up form asks it: off, optional or required')
    .option('--pattern <regex>', 'For --type pattern: the regular expression a value must match')
    .option('--key <key>', 'The key values are stored by (letters and digits); default: made from the name')
    .option('--json', JSON_HELP)
    .action(
      action(deps, async (ctx, given: string, opts: { type?: string; atSignUp?: string; pattern?: string; key?: string; json?: boolean }) => {
        const name = given.trim();
        const missing = [
          ...(opts.type === undefined ? [{ name: 'type', question: 'What does this field hold?', type: 'enum' as const, options: ['text', 'number', 'whole-number', 'email', 'phone', 'yes-no', 'pattern'], flag: '--type <type>' }] : []),
          ...(opts.atSignUp === undefined ? [{ name: 'atSignUp', question: 'Does the sign-up form ask for it: off (not asked), optional or required?', type: 'enum' as const, options: [...ASKED], flag: '--at-sign-up <asked>' }] : []),
        ];
        if (missing.length > 0) throw decisionNeeded('bridge auth user-fields add', missing, `Adding the field "${name}".`);
        const type = typeOf(opts.type as string);
        const signUp = askedOf(opts.atSignUp as string);
        if (type !== 'regex' && opts.pattern !== undefined) throw new CliError('invalid', 'Only a pattern field takes --pattern. Nothing was changed.', { hint: 'Leave --pattern out, or use --type pattern.' });
        const regex = type === 'regex' ? patternOf(opts.pattern) : null;
        const label = opts.key ?? keyOf(name);
        if (!/^[A-Za-z][A-Za-z0-9]*$/.test(label)) throw new CliError('invalid', `"${label}" cannot be a field's key: letters and digits, starting with a letter. Nothing was changed.`, { hint: 'Give the field a name with letters, or pass --key.' });
        const { c, appId } = await ctx.forApp();
        const current = await read(c, appId);
        if (find(current, label) !== null || find(current, name) !== null) throw new CliError('conflict', `The app has a field called ${name} (${label}) already. Nothing was changed.`, { hint: `Change it with \`bridge auth user-fields set ${label}\`.` });
        const saved = await userFields.save(c, appId, { own: [...asSaved(current.own), { label, userLabel: name, type, ...(regex === null ? {} : { regex }), signUp }] });
        show(ctx, opts.json, viewOf(saved, await signInWithOf(c, appId)), `Added ${name} (${label}).`, { added: label });
      }),
    );

  fields
    .command('set <field>')
    .description('Change a field, by its key or name. A built-in field (firstName, lastName, username, phoneNumber) changes only --at-sign-up; one of the app\'s own also takes a new name (its key stays), type and pattern. Only what you pass changes')
    .option('--at-sign-up <asked>', 'How the sign-up form asks it: off, optional or required')
    .option('--name <name>', 'Own fields: the new name people see')
    .option('--type <type>', `Own fields: what it holds: ${TYPE_HELP}`)
    .option('--pattern <regex>', 'Own pattern fields: the regular expression a value must match')
    .option('--json', JSON_HELP)
    .action(
      action(deps, async (ctx, named: string, opts: { atSignUp?: string; name?: string; type?: string; pattern?: string; json?: boolean }) => {
        if (opts.atSignUp === undefined && opts.name === undefined && opts.type === undefined && opts.pattern === undefined) {
          throw new CliError('invalid', 'Nothing to change was given. Nothing was changed.', { hint: 'Pass --at-sign-up, and for one of the app\'s own fields --name, --type or --pattern.' });
        }
        const signUp = opts.atSignUp === undefined ? undefined : askedOf(opts.atSignUp);
        const newType = opts.type === undefined ? undefined : typeOf(opts.type);
        const { c, appId } = await ctx.forApp();
        const current = await read(c, appId);
        const found = find(current, named);
        if (found === null) throw notFound(named);
        if ('email' in found) throw new CliError('invalid', 'Email is always required and does not change. Nothing was changed.');
        let saved: UserFields;
        let key: string;
        if ('builtIn' in found) {
          const fixed = [...(opts.name === undefined ? [] : ['--name']), ...(opts.type === undefined ? [] : ['--type']), ...(opts.pattern === undefined ? [] : ['--pattern'])];
          if (fixed.length > 0) throw new CliError('invalid', `${found.builtIn} is a built-in field: only --at-sign-up changes, not ${fixed.join(', ')}. Nothing was changed.`);
          key = found.builtIn;
          saved = await userFields.save(c, appId, { builtIn: { [found.builtIn]: signUp } });
        } else {
          const type = newType ?? found.own.type;
          if (type !== 'regex' && opts.pattern !== undefined) throw new CliError('invalid', 'Only a pattern field takes --pattern. Nothing was changed.', { hint: 'Leave --pattern out, or add --type pattern.' });
          const regex = type === 'regex' ? patternOf(opts.pattern ?? found.own.regex ?? undefined) : null;
          const changed: OwnField = { label: found.own.label, userLabel: opts.name === undefined ? found.own.userLabel : opts.name.trim(), type, regex, signUp: signUp ?? found.own.signUp };
          key = found.own.label;
          saved = await userFields.save(c, appId, { own: asSaved(current.own.map((each) => (each.label === key ? changed : each))) });
        }
        show(ctx, opts.json, viewOf(saved, await signInWithOf(c, appId)), `Changed ${key}.`, { changed: key });
      }),
    );

  fields
    .command('remove <field>')
    .description("Remove one of the app's own fields, by its key or name. Sign-up stops asking it and new values are refused; values people already gave stay on their records. A built-in field is switched off with `set <field> --at-sign-up off`, never removed")
    .option('--dry-run', 'Say what would be removed, and remove nothing')
    .option('--yes', 'Confirm the removal')
    .option('--json', JSON_HELP)
    .action(
      action(deps, async (ctx, named: string, opts: { dryRun?: boolean; yes?: boolean; json?: boolean }) => {
        const { c, appId } = await ctx.forApp();
        const current = await read(c, appId);
        const found = find(current, named);
        if (found === null) throw notFound(named);
        if (!('own' in found)) {
          throw new CliError('invalid', `${'email' in found ? 'email' : found.builtIn} is built in and is never removed. Nothing was changed.`, 'email' in found ? {} : { hint: `Switch it off instead: bridge auth user-fields set ${found.builtIn} --at-sign-up off` });
        }
        const key = found.own.label;
        const effect = 'Sign-up stops asking it and new values are refused; values people already gave stay on their records.';
        if (opts.dryRun === true) {
          if (opts.json === true) return ctx.io.result({ dryRun: true, field: { key, name: found.own.userLabel ?? key, type: found.own.type, atSignUp: found.own.signUp }, effect });
          return ctx.io.text(`Would remove ${found.own.userLabel ?? key} (${key}), ${TYPE_WORDS[found.own.type]}, ${found.own.signUp} at sign-up.\n${effect}\nNothing was changed. To remove it: bridge auth user-fields remove ${key} --yes\n`);
        }
        if (opts.yes !== true) throw new CliError('invalid', 'Confirm the removal with --yes. Nothing was changed.', { hint: `\`bridge auth user-fields remove ${key} --dry-run\` says what it would do first.` });
        const saved = await userFields.save(c, appId, { own: asSaved(current.own.filter((each) => each.label !== key)) });
        show(ctx, opts.json, viewOf(saved, await signInWithOf(c, appId)), `Removed ${found.own.userLabel ?? key} (${key}).`, { removed: key });
      }),
    );

  auth
    .command('sign-in-with [choice]')
    .description('What the app\'s people sign in with: email (the default) or username. Codes, password resets, invites and notices still go to their email. Without a choice, shows it')
    .option('--ask-username <asked>', 'With username, when sign-up does not ask for one yet: optional or required')
    .option('--json', JSON_HELP)
    .action(
      action(deps, async (ctx, choice: string | undefined, opts: { askUsername?: string; json?: boolean }) => {
        const { c, appId } = await ctx.forApp();
        let found = await read(c, appId);
        if (choice === undefined) return show(ctx, opts.json, viewOf(found, await signInWithOf(c, appId)));
        const wanted = choice.trim().toLowerCase();
        if (wanted !== 'email' && wanted !== 'username') throw new CliError('invalid', `"${choice}" is neither email nor username. Nothing was changed.`, { hint: 'email: people sign in with their email address. username: with their username.' });
        const ask = opts.askUsername === undefined ? undefined : askedOf(opts.askUsername);
        if (ask === 'off') throw new CliError('invalid', '--ask-username is optional or required. Nothing was changed.');
        if (ask !== undefined && wanted !== 'username') throw new CliError('invalid', '--ask-username goes with username. Nothing was changed.', { hint: 'Leave it out, or set the field with `bridge auth user-fields set username --at-sign-up <asked>`.' });
        if (wanted === 'username' && found.builtIn.username === 'off' && ask === undefined) {
          throw decisionNeeded(
            'bridge auth sign-in-with username',
            [{ name: 'askUsername', question: 'Sign-up does not ask for a username yet. Should it: optional or required?', type: 'enum', options: ['optional', 'required'], flag: '--ask-username <asked>' }],
            'New people would have no username to sign in with.',
          );
        }
        // The sign-in setting first: it is the one that may need a recent sign-in, so a refusal leaves both as they were.
        const settings = await signInSettings.update(c, appId, { signInWith: wanted });
        if (ask !== undefined && found.builtIn.username !== ask) found = await userFields.save(c, appId, { builtIn: { username: ask } });
        const now = settings.signInWith === 'username' ? 'username' : 'email';
        show(ctx, opts.json, viewOf(found, now), `People now sign in with their ${now}.`);
      }),
    );
}
