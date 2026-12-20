import { useState, type ReactNode } from "react";
import { Plus, MoreHorizontal, Clock, ArrowUpRight } from "lucide-react";
import { useTheme, type Theme } from "../lib/useTheme";
import { formatMoney } from "../lib/money";
import { Button } from "../ui/Button";
import { Field } from "../ui/Field";
import { Input, Select } from "../ui/Input";
import { AmountInput } from "../ui/AmountInput";
import { Picker } from "../ui/Picker";
import { DateInput } from "../ui/DateInput";
import { PeriodPicker } from "../ui/PeriodPicker";
import { Segmented } from "../ui/Segmented";
import { Card } from "../ui/Card";
import { KpiStrip } from "../ui/KpiStrip";
import { Table } from "../ui/Table";
import { Drawer } from "../ui/Drawer";
import { Dialog } from "../ui/Dialog";
import { Menu } from "../ui/Menu";
import { Toast, toast } from "../ui/Toast";
import { Avatar } from "../ui/Avatar";
import { Badge } from "../ui/Badge";
import { Empty } from "../ui/Empty";
import { Skeleton } from "../ui/Skeleton";
import { BarChart } from "../ui/BarChart";
import { LineChart } from "../ui/LineChart";
import { Donut } from "../ui/Donut";
import { CommandPalette, type CommandItem } from "../ui/CommandPalette";
const states = [
  "Default",
  "Hover",
  "Focus",
  "Disabled",
  "Loading",
  "Error",
  "Empty",
] as const;
const chartRows = [
  { label: "Mon", income: 5295000, expense: 3200000 },
  { label: "Tue", income: 3600000, expense: 2800000 },
  { label: "Wed", income: 6100000, expense: 4500000 },
  { label: "Thu", income: 4800000, expense: 2300000 },
  { label: "Fri", income: 7200000, expense: 4100000 },
  { label: "Sat", income: 5600000, expense: 3200000 },
];
const entries = [
  {
    id: "482",
    date: "20 Dec 2026",
    name: "Kashif Property Dealer",
    kind: "Receive payment",
    amount: 5295000,
  },
  {
    id: "481",
    date: "20 Dec 2026",
    name: "Rent",
    kind: "Expense",
    amount: -1200000,
  },
  {
    id: "480",
    date: "19 Dec 2026",
    name: "Adeel Traders",
    kind: "Purchase",
    amount: -2850000,
  },
];
function Story({ name, children }: { name: string; children: ReactNode }) {
  return (
    <Card title={name}>
      <div data-component={name}>{children}</div>
    </Card>
  );
}
export default function UiPage() {
  const { theme, setTheme } = useTheme(),
    [state, setState] = useState<(typeof states)[number]>("Default"),
    [amount, setAmount] = useState(5295000),
    [expression, setExpression] = useState("1200+350"),
    [person, setPerson] = useState("kashif"),
    [date, setDate] = useState("2026-12-20"),
    [period, setPeriod] = useState({ from: "2026-12-01", to: "2026-12-20" }),
    [segment, setSegment] = useState("All entries"),
    [large, setLarge] = useState(false);
  const disabled = state === "Disabled",
    loading = state === "Loading",
    empty = state === "Empty",
    error = state === "Error";
  const stateClass =
    state === "Hover"
      ? "forced-hover"
      : state === "Focus"
        ? "forced-focus"
        : "";
  const content = (children: ReactNode) =>
    loading ? (
      <div className="stack">
        <Skeleton />
        <Skeleton width="70%" />
      </div>
    ) : (
      children
    );
  const commands: CommandItem[] = [
    {
      id: "page",
      label: "Daily book",
      group: "Pages",
      onSelect: () => toast("Daily book selected"),
    },
    {
      id: "person",
      label: "Kashif Property Dealer",
      group: "People",
      onSelect: () => setPerson("kashif"),
    },
    {
      id: "cash",
      label: "1000 Cash in hand",
      group: "Accounts",
      onSelect: () => toast("Cash in hand selected"),
    },
    {
      id: "item",
      label: "Cement bag",
      group: "Items",
      onSelect: () => toast("Cement bag selected"),
    },
    {
      id: "entry",
      label: "Entry #482 · Rs 52,950",
      group: "Entries",
      onSelect: () => toast("Entry #482 selected"),
    },
  ];
  return (
    <div className={`state-${state.toLowerCase()}`}>
      <aside className="kit-sidebar" aria-label="Component catalog">
        <div className="kit-brand">
          Shop Pro <span className="meta">/ v2</span>
        </div>
        <div className="stack">
          <span className="meta" style={{ paddingLeft: "var(--space-3)" }}>
            FOUNDATIONS
          </span>
          <nav className="kit-nav">
            <a href="#/dev/ui">UI kit</a>
            <a href="#controls">Controls</a>
            <a href="#data">Data display</a>
            <a href="#charts">Charts</a>
            <a href="#overlays">Overlays</a>
            <a href="#feedback">Feedback</a>
          </nav>
        </div>
        <div className="kit-sidebar-footer stack">
          <div className="row">
            <Avatar name="Jamal Yaqoob" />
            <div>
              <div>Jamal Yaqoob</div>
              <div className="meta">Kashif Property Dealer</div>
            </div>
          </div>
          <span className="meta">Design reference · 02</span>
        </div>
      </aside>
      <main className="kit-main">
        <header className="kit-header">
          <div className="kit-title">
            <div className="meta">DEVELOPMENT / COMPONENTS</div>
            <h1>UI kit</h1>
            <p className="meta">
              The building blocks of a quieter business day.
            </p>
          </div>
          <div className="row">
            <CommandPalette items={empty ? [] : commands} disabled={disabled} />
            <Segmented<Theme>
              label="Theme"
              value={theme}
              onValueChange={setTheme}
              options={[
                { value: "light", label: "Light" },
                { value: "dark", label: "Dark" },
                { value: "system", label: "System" },
              ]}
            />
          </div>
        </header>
        <div className="kit-toolbar row spread">
          <Segmented
            label="Preview state"
            value={state}
            options={states.map((value) => ({ value, label: value }))}
            onValueChange={setState}
          />
          <span className="meta">Onest · 4-point spacing · CSS motion</span>
        </div>
        {error && (
          <p
            role="alert"
            className="error"
            style={{ marginBottom: "var(--space-4)" }}
          >
            Books are closed through 30 Sep 2026
          </p>
        )}
        <section aria-label="Design foundations" className="kit-grid three">
          <Card title="Type">
            <div className="figure number">Rs 52,950</div>
            <p>Kashif Property Dealer</p>
            <span className="meta">
              Figures first. Short labels. Tabular numbers.
            </span>
          </Card>
          <Card title="Palette">
            <div className="swatches">
              {["--ink", "--ink-2", "--accent", "--surface-3", "--neg"].map(
                (token) => (
                  <span
                    key={token}
                    className="swatch"
                    style={{ background: `var(${token})` }}
                    title={token}
                  />
                ),
              )}
            </div>
            <p className="meta" style={{ marginTop: "var(--space-3)" }}>
              Neutral surfaces. Purposeful colour.
            </p>
          </Card>
          <Card title="Status">
            <div className="row">
              <Badge>Posted</Badge>
              <Badge tone="pos">Profit</Badge>
              <Badge tone="warn">
                <Clock />
                Pending
              </Badge>
              <Badge tone="neg">Overdue · 45 days</Badge>
            </div>
          </Card>
        </section>
        <section id="controls" className="kit-section">
          <div className="section-heading">
            <h2>Controls</h2>
            <span className="meta">01 / Actions and entry</span>
          </div>
          <div className="kit-grid">
            <Story name="Button">
              <div className="stack">
                <div className="row">
                  <Button
                    variant="primary"
                    disabled={disabled}
                    loading={loading}
                    className={stateClass}
                    onClick={() => toast("Entry posted")}
                  >
                    Post entry
                  </Button>
                  <Button disabled={disabled}>Save draft</Button>
                  <Button variant="ghost">Cancel</Button>
                  <Button variant="danger">Delete entry</Button>
                </div>
                <div className="row">
                  <Button size="sm">Small</Button>
                  <Button iconOnly aria-label="Add entry">
                    <Plus />
                  </Button>
                  <Button disabled>Disabled</Button>
                  <Button loading>Posting entry</Button>
                  <Button className="forced-hover">Hover</Button>
                  <Button className="forced-focus">Focus</Button>
                </div>
              </div>
            </Story>
            <Story name="Field / Input / Select">
              <div className="demo-controls">
                <Field
                  label="Business name"
                  error={error ? "Enter a business name" : undefined}
                >
                  <Input
                    disabled={disabled}
                    defaultValue={empty ? "" : "Kashif Property Dealer"}
                    className={stateClass}
                  />
                </Field>
                <Field
                  label="Entry type"
                  error={error ? "Choose an entry type" : undefined}
                >
                  <Select
                    disabled={disabled}
                    defaultValue="sale"
                    options={
                      empty
                        ? []
                        : [
                            { value: "sale", label: "Sale" },
                            { value: "purchase", label: "Purchase" },
                            { value: "expense", label: "Expense" },
                          ]
                    }
                  />
                </Field>
              </div>
            </Story>
            <Story name="AmountInput">
              <div className="stack">
                <Field
                  label="Amount"
                  error={error ? "Enter an amount" : undefined}
                >
                  <AmountInput
                    value={empty ? undefined : amount}
                    disabled={disabled || loading}
                    onValueChange={setAmount}
                    className={stateClass}
                  />
                </Field>
                <span className="meta number">
                  {formatMoney(amount, { rs: true })}
                </span>
                <Field label="Calculator expression" error={error ? "Enter an amount" : undefined}><AmountInput textValue={expression} onTextChange={setExpression} onValueChange={() => {}} disabled={disabled || loading} className={stateClass} /></Field>
              </div>
            </Story>
            <Story name="Picker">
              <div className="stack">
                <Field
                  label="Customer"
                  error={error ? "Choose a customer" : undefined}
                >
                  <Picker
                    addLabel="New person"
                    onAdd={() => toast("Add person selected")}
                    id="customer-picker"
                    label="Choose customer"
                    value={person}
                    disabled={disabled || loading}
                    options={
                      empty
                        ? []
                        : [
                            {
                              value: "kashif",
                              label: "Kashif Property Dealer",
                              meta: "Customer",
                            },
                            {
                              value: "adeel",
                              label: "Adeel Traders",
                              meta: "Customer",
                            },
                            {
                              value: "sana",
                              label: "Sana & Co.",
                              meta: "Customer",
                            },
                          ]
                    }
                    onValueChange={setPerson}
                  />
                </Field>
                <Field
                  label="Account"
                  error={error ? "Choose an account" : undefined}
                >
                  <Picker
                    label="Choose account"
                    disabled={disabled}
                    value="cash"
                    options={
                      empty
                        ? []
                        : [
                            {
                              value: "cash",
                              label: "Cash in hand",
                              meta: "1000",
                            },
                            {
                              value: "bank",
                              label: "Bank account",
                              meta: "1010",
                            },
                          ]
                    }
                    onValueChange={() => {}}
                  />
                </Field>
              </div>
            </Story>
            <Story name="DateInput / PeriodPicker">
              <div className="demo-controls">
                <Field
                  label="Entry date"
                  error={error ? "Choose a date" : undefined}
                >
                  <DateInput
                    value={date}
                    onValueChange={setDate}
                    disabled={disabled}
                  />
                </Field>
                <header className="row spread" data-period-header>
                  <h3>Daily book</h3>
                  <PeriodPicker
                    allDates
                    value={period}
                    onValueChange={setPeriod}
                    disabled={disabled}
                  />
                </header>
              </div>
            </Story>
            <Story name="Segmented">
              {content(
                <Segmented
                  label="Entry filter"
                  value={segment}
                  options={["All entries", "Money in", "Money out"].map(
                    (value) => ({ value, label: value }),
                  )}
                  onValueChange={setSegment}
                  disabled={disabled}
                />,
              )}
            </Story>
          </div>
        </section>
        <section id="data" className="kit-section">
          <div className="section-heading">
            <h2>Data display</h2>
            <span className="meta">02 / Clear, readable figures</span>
          </div>
          <div data-component="KpiStrip">
            {content(
              <KpiStrip
                cells={[
                  {
                    label: "Receivable",
                    paisa: empty ? 0 : 5295000,
                    meta: "12 customers",
                    href: "#data",
                  },
                  {
                    label: "Payable",
                    paisa: empty ? 0 : 2850000,
                    meta: "8 suppliers",
                  },
                  {
                    label: "Net profit",
                    paisa: empty ? 0 : 1845000,
                    meta: "This month",
                    tone: "pos",
                  },
                ]}
              />,
            )}
          </div>
          <div className="kit-grid" style={{ marginTop: "var(--space-4)" }}>
            <div data-component="Card">
              <Card
                title="Cash in hand"
                action={<a href="#data">View ledger</a>}
              >
                {content(
                  <>
                    <strong className="figure number">
                      {formatMoney(empty ? 0 : 7850000, { rs: true })}
                    </strong>
                    <p className="meta">As at 20 Dec 2026</p>
                  </>,
                )}
              </Card>
            </div>
            <Story name="Avatar / Badge">
              <div className="stack">
                <div className="row">
                  {([24, 32, 40] as const).map((size) => (
                    <Avatar
                      key={size}
                      name="Kashif Property Dealer"
                      size={size}
                    />
                  ))}
                  <span>Kashif Property Dealer</span>
                </div>
                <div className="row">
                  <Badge>Posted</Badge>
                  <Badge tone="warn">
                    <Clock />
                    Pending sync
                  </Badge>
                  <Badge tone="neg">−Rs 1,200</Badge>
                </div>
              </div>
            </Story>
          </div>
          <div style={{ marginTop: "var(--space-4)" }} data-component="Table">
            <Card
              title="Recent entries"
              action={
                <button
                  className="button ghost sm"
                  onClick={() => setLarge((v) => !v)}
                >
                  {large ? "Show sample" : "Show 240 rows"}
                </button>
              }
            >
              {content(
                <Table
                  label="Recent entries"
                  data={
                    empty
                      ? []
                      : large
                        ? Array.from({ length: 240 }, (_, i) => ({
                            ...entries[i % 3]!,
                            id: String(i),
                          }))
                        : entries
                  }
                  columns={[
                    { key: "date", label: "Date" },
                    { key: "name", label: "Name" },
                    { key: "kind", label: "Type" },
                    {
                      key: "amount",
                      label: "Amount (Rs)",
                      numeric: true,
                      render: (r) => formatMoney(r.amount, { sign: true }),
                    },
                  ]}
                  onRowClick={
                    disabled
                      ? undefined
                      : (r) => toast(`Entry #${r.id} selected`)
                  }
                />,
              )}
            </Card>
          </div>
        </section>
        <section id="charts" className="kit-section">
          <div className="section-heading">
            <h2>Charts</h2>
            <span className="meta">03 / The shape of the business</span>
          </div>
          <div className="kit-grid">
            <Story name="BarChart">
              {content(<BarChart rows={empty ? [] : chartRows} />)}
            </Story>
            <Story name="LineChart">
              {content(<LineChart rows={empty ? [] : chartRows} />)}
            </Story>
            <Story name="Donut">
              {content(
                <Donut
                  label="Outstanding"
                  items={
                    empty
                      ? []
                      : [
                          { label: "Receivable", paisa: 5295000, onSelect: () => toast("Receivable selected") },
                          { label: "Payable", paisa: 2850000, onSelect: () => toast("Payable selected") },
                        ]
                  }
                />,
              )}
            </Story>
            <Story name="Chart empty states">
              <BarChart rows={[]} />
              <Donut items={[]} />
            </Story>
          </div>
        </section>
        <section id="overlays" className="kit-section">
          <div className="section-heading">
            <h2>Overlays</h2>
            <span className="meta">04 / Focus on one thing</span>
          </div>
          <div className="kit-grid">
            <Story name="Drawer">
              <div className="stack">
                <p className="meta">Entry #482 · Kashif Property Dealer</p>
                <div className="row">
                  {(["md", "lg"] as const).map((size) => (
                    <Drawer
                      key={size}
                      size={size}
                      title="Entry #482"
                      description="Kashif Property Dealer"
                      trigger={
                        <Button disabled={disabled}>
                          Open {size === "md" ? "480" : "720"} drawer{" "}
                          <ArrowUpRight />
                        </Button>
                      }
                      footer={
                        <>
                          <Button onClick={() => toast("Entry kept")}>
                            Keep entry
                          </Button>
                          <Button
                            variant="primary"
                            onClick={() => toast("Entry updated")}
                          >
                            Save entry
                          </Button>
                        </>
                      }
                    >
                      <div className="stack">
                        <Field label="Amount">
                          <AmountInput
                            value={amount}
                            onValueChange={setAmount}
                          />
                        </Field>
                        <Field label="Note">
                          <Input defaultValue="Payment received" />
                        </Field>
                      </div>
                    </Drawer>
                  ))}
                </div>
              </div>
            </Story>
            <Story name="Dialog">
              <div className="row">
                <Dialog
                  title="Delete entry #482?"
                  description="This removes the entry from your books. You can restore it later."
                  trigger={
                    <Button disabled={disabled}>Confirm deletion</Button>
                  }
                  footer={
                    <Button
                      variant="danger"
                      onClick={() =>
                        toast("Entry deleted", {
                          label: "Undo",
                          onClick: () => toast("Entry restored"),
                        })
                      }
                    >
                      Delete entry
                    </Button>
                  }
                >
                  <p>Kashif Property Dealer · Rs 52,950</p>
                </Dialog>
                <Dialog
                  title="Settings"
                  size="xl"
                  trigger={<Button disabled={disabled}>Settings · 960</Button>}
                >
                  <Field label="Business name">
                    <Input defaultValue="Kashif Property Dealer" />
                  </Field>
                </Dialog>
              </div>
            </Story>
            <Story name="Menu">
              <Menu
                trigger={
                  <Button
                    disabled={disabled}
                    iconOnly
                    aria-label="Entry actions"
                  >
                    <MoreHorizontal />
                  </Button>
                }
                items={
                  empty
                    ? []
                    : [
                        {
                          label: "Edit entry",
                          onSelect: () => toast("Edit selected"),
                        },
                        {
                          label: "Duplicate entry",
                          onSelect: () => toast("Duplicate selected"),
                        },
                        { label: "Export", disabled: true, onSelect: () => {} },
                        {
                          label: "Delete entry",
                          danger: true,
                          onSelect: () => toast("Entry deleted"),
                        },
                      ]
                }
              />
            </Story>
            <Story name="CommandPalette">
              <p className="meta">
                Use the Search button or Ctrl K. Pages, people, accounts, items
                and entries share one search.
              </p>
            </Story>
          </div>
        </section>
        <section id="feedback" className="kit-section">
          <div className="section-heading">
            <h2>Feedback</h2>
            <span className="meta">05 / Quiet reassurance</span>
          </div>
          <div className="kit-grid">
            <Story name="Toast">
              <div className="stack">
                <span className="meta">A single action. Five seconds.</span>
                <div className="row">
                  <Button
                    disabled={disabled}
                    onClick={() =>
                      toast("Entry deleted", {
                        label: "Undo",
                        onClick: () => toast("Entry restored"),
                      })
                    }
                  >
                    Show toast with Undo
                  </Button>
                  <Button variant="ghost" onClick={() => toast("Entry posted")}>
                    Show message
                  </Button>
                </div>
              </div>
            </Story>
            <Story name="Empty">
              <Empty
                title="No entries yet"
                action={
                  <Button
                    disabled={disabled}
                    onClick={() =>
                      document.getElementById("controls")?.scrollIntoView()
                    }
                  >
                    Add entry
                  </Button>
                }
              />
            </Story>
            <Story name="Skeleton">
              <div className="stack">
                <Skeleton width="35%" />
                <Skeleton height={28} width="70%" />
                <Skeleton />
              </div>
            </Story>
            <Story name="Field error">
              <Field label="Amount" error="Enter an amount">
                <Input defaultValue="12..50" />
              </Field>
            </Story>
          </div>
        </section>
        <footer className="kit-foot meta row spread">
          <span>Shop Pro / UI kit</span>
          <span>Light and dark · Keyboard ready · Reduced motion</span>
        </footer>
      </main>
      <div className="phone-action">
        <Button
          onClick={() => document.getElementById("controls")?.scrollIntoView()}
        >
          <Plus />
          New entry
        </Button>
      </div>
      <Toast />
    </div>
  );
}
