import React, { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  brand,
  money,
  parseForm,
  staffInviteSchema,
  userErrorMessage,
  type ApiClient,
  type BusinessApplication,
  type ContentReport,
  type Lead,
  type Listing,
} from "@autocars/core";

const sections = {
  overview: "Overview",
  inventory: "Inventory",
  leads: "Enquiries",
  businesses: "Business applications",
  users: "People",
  reports: "Reports",
  audit: "Activity log",
  payments: "Payment history",
};
export type AdminSection = keyof typeof sections;
const tabs = Object.keys(sections) as AdminSection[];
export function adminSection(value: string): AdminSection | undefined {
  return tabs.find((tab) => tab === value);
}

type Overview = {
  pending: number;
  published: number;
  businessPending: number;
  users: number;
  leads: number;
  reportsOpen: number;
};
type Person = {
  id: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
};
type Activity = {
  id: string;
  action: string;
  actor: string | null;
  created_at: string;
};
type Payment = {
  id: string;
  name: string;
  amount: number;
  status: string;
  error: string;
};
type Mutation = (request: () => Promise<unknown>) => Promise<void>;

function Button({
  children,
  onPress,
  disabled,
  selected,
  badge,
  badgeLabel = "listings awaiting review",
}: {
  children: string;
  onPress: () => void;
  disabled?: boolean;
  selected?: boolean;
  badge?: number;
  badgeLabel?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        badge ? `${children}, ${badge} ${badgeLabel}` : children
      }
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.button,
        selected && styles.selected,
        disabled && styles.disabled,
      ]}
    >
      <Text style={[styles.buttonText, selected && styles.selectedText]}>
        {children}
      </Text>
      {!!badge && <Text style={styles.reviewBadge}>{badge}</Text>}
    </Pressable>
  );
}

function Input({
  label,
  value,
  onChangeText,
  email,
  maxLength,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  email?: boolean;
  maxLength?: number;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.meta}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize={email ? "none" : "sentences"}
        keyboardType={email ? "email-address" : "default"}
        maxLength={maxLength}
        onChangeText={onChangeText}
        style={styles.input}
        value={value}
      />
    </View>
  );
}

function Card({
  title,
  children,
  onTitlePress,
}: {
  title: string;
  children: ReactNode;
  onTitlePress?: () => void;
}) {
  return (
    <View style={styles.card}>
      {onTitlePress ? (
        <Pressable accessibilityRole="button" onPress={onTitlePress}>
          <Text style={[styles.heading, styles.listingTitle]}>{title}</Text>
        </Pressable>
      ) : (
        <Text style={styles.heading}>{title}</Text>
      )}
      {children}
    </View>
  );
}

function confirm(
  title: string,
  message: string,
  action: string,
  onPress: () => void,
  destructive = false,
) {
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: action, style: destructive ? "destructive" : "default", onPress },
  ]);
}

function contact(url: string) {
  void Linking.openURL(url).catch(() =>
    Alert.alert(
      "Couldn’t open contact details",
      "Try calling or emailing the address shown.",
    ),
  );
}

function Resource<T extends { id: string }>({
  api,
  path,
  revision,
  title,
  header,
  render,
  onRefresh,
}: {
  api: ApiClient;
  path: string;
  revision: number;
  title: string;
  header?: ReactNode;
  render: (item: T, mutate: Mutation, busy: boolean) => ReactNode;
  onRefresh?: () => void;
}) {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const pending = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void api
      .request<{ items: T[] }>(path, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setItems(result.items);
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted)
          setError(userErrorMessage(e, "We couldn’t load this section."));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [api, path, revision, reload]);

  async function mutate(request: () => Promise<unknown>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      await request();
      setReload((value) => value + 1);
    } catch (e) {
      Alert.alert("Update failed", userErrorMessage(e));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <FlatList
      contentContainerStyle={styles.content}
      data={items}
      keyExtractor={(item) => item.id}
      renderItem={({ item }) => <>{render(item, mutate, busy)}</>}
      keyboardShouldPersistTaps="handled"
      refreshing={loading}
      onRefresh={() => {
        setReload((value) => value + 1);
        onRefresh?.();
      }}
      ListHeaderComponent={
        <View style={styles.field}>
          <Text accessibilityRole="header" style={styles.heading}>
            {title}
          </Text>
          {header}
          {!!error && (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          )}
        </View>
      }
      ListEmptyComponent={
        !loading && !error ? (
          <Text style={styles.meta}>No records to show.</Text>
        ) : undefined
      }
    />
  );
}

export function AdminListingActions({
  car,
  api,
  mutate,
  busy,
  editCar,
  currentId,
}: {
  car: Listing;
  api: ApiClient;
  mutate: Mutation;
  busy: boolean;
  editCar: (car: Listing) => void;
  currentId: string;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const expired = !!car.paidUntil && Date.parse(car.paidUntil) <= Date.now();
  const moderate = (status: Listing["status"], featured = false, note = "") =>
    api.patch(`/admin/listings/${car.id}`, { status, featured, reason: note });
  return (
    <>
      <View style={styles.actions}>
        {car.phone ? (
          <Button onPress={() => contact(`tel:${car.phone}`)}>
            Call seller
          </Button>
        ) : null}
        {car.status !== "published" || expired ? (
          <Button
            disabled={busy}
            onPress={() =>
              confirm(
                "Publish listing?",
                "Confirm you’ve agreed on advertising terms with the seller before publishing.",
                "Publish",
                () => void mutate(() => moderate("published")),
              )
            }
          >
            Approve
          </Button>
        ) : (
          <Button
            disabled={busy}
            onPress={() =>
              void mutate(() => moderate("published", !car.featured))
            }
          >
            {car.featured ? "Unfeature" : "Feature"}
          </Button>
        )}
        {car.status !== "rejected" && (
          <Button disabled={busy} onPress={() => setRejecting(!rejecting)}>
            Reject
          </Button>
        )}
        {car.ownerId === currentId && (
          <Button onPress={() => editCar(car)}>Edit</Button>
        )}
        {car.status !== "sold" && (
          <Button
            disabled={busy}
            onPress={() =>
              confirm(
                "Mark sold?",
                "This removes the vehicle from the public catalogue.",
                "Mark sold",
                () => void mutate(() => api.post(`/listings/${car.id}/sold`)),
              )
            }
          >
            Mark sold
          </Button>
        )}
        <Button
          disabled={busy}
          onPress={() =>
            confirm(
              "Delete listing?",
              "The listing and its enquiries will be permanently removed.",
              "Delete",
              () => void mutate(() => api.delete(`/listings/${car.id}`)),
              true,
            )
          }
        >
          Delete
        </Button>
      </View>
      {rejecting && (
        <>
          <Input
            label="Reason for rejection"
            value={reason}
            onChangeText={setReason}
            maxLength={500}
          />
          <Button
            disabled={busy || !reason.trim()}
            onPress={() =>
              void mutate(async () => {
                await moderate("rejected", false, reason.trim());
                setRejecting(false);
                setReason("");
              })
            }
          >
            Send back to seller
          </Button>
        </>
      )}
    </>
  );
}

function BusinessCard({
  application,
  api,
  mutate,
  busy,
}: {
  application: BusinessApplication;
  api: ApiClient;
  mutate: Mutation;
  busy: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(application.reviewNote);
  const [reference, setReference] = useState(application.agreementReference);
  function update(status: "contacted" | "active" | "rejected" | "suspended") {
    void mutate(async () => {
      await api.patch(`/admin/businesses/${application.id}`, {
        status,
        note,
        agreementReference: reference,
        termsConfirmed: status === "active",
      });
      setEditing(false);
    });
  }
  return (
    <Card title={application.businessName}>
      <Text style={styles.meta}>
        {application.status} · {application.city}, {application.province}
      </Text>
      <Text style={styles.meta}>
        {application.contactName} · {application.phone}
      </Text>
      <Text style={styles.meta}>{application.email}</Text>
      {!!application.message && (
        <Text style={styles.meta}>{application.message}</Text>
      )}
      <View style={styles.actions}>
        <Button onPress={() => contact(`tel:${application.phone}`)}>
          Call
        </Button>
        {application.email && (
          <Button onPress={() => contact(`mailto:${application.email}`)}>
            Email
          </Button>
        )}
        <Button onPress={() => setEditing(!editing)}>
          {editing ? "Cancel" : "Update application"}
        </Button>
      </View>
      {editing && (
        <>
          <Input
            label="Review note"
            value={note}
            onChangeText={setNote}
            maxLength={1500}
          />
          <Input
            label="Agreement reference"
            value={reference}
            onChangeText={setReference}
            maxLength={500}
          />
          <View style={styles.actions}>
            <Button
              disabled={busy || note.trim().length < 5}
              onPress={() => update("contacted")}
            >
              Mark contacted
            </Button>
            <Button
              disabled={busy || note.trim().length < 5 || !reference.trim()}
              onPress={() =>
                confirm(
                  "Activate business?",
                  "Confirm that the agreement has been concluded.",
                  "Activate",
                  () => update("active"),
                )
              }
            >
              Activate
            </Button>
            <Button
              disabled={busy || note.trim().length < 5}
              onPress={() => update("rejected")}
            >
              Reject
            </Button>
            <Button
              disabled={busy || note.trim().length < 5}
              onPress={() => update("suspended")}
            >
              Suspend
            </Button>
          </View>
        </>
      )}
    </Card>
  );
}

function People({
  api,
  revision,
  currentId,
}: {
  api: ApiClient;
  revision: number;
  currentId: string;
}) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [inviting, setInviting] = useState(false);
  const [invites, setInvites] = useState(0);
  async function invite() {
    setInviting(true);
    try {
      const result = await api.post<{ inviteSent: boolean }>(
        "/admin/users",
        parseForm(staffInviteSchema, { name, email }),
      );
      Alert.alert(
        result.inviteSent ? "Invitation sent" : "Account created",
        result.inviteSent
          ? `A one-time setup link was sent to ${email}.`
          : `Ask ${email} to use Forgot password to request a setup link.`,
      );
      setName("");
      setEmail("");
      setInvites((value) => value + 1);
    } catch (e) {
      Alert.alert("Invitation failed", userErrorMessage(e));
    } finally {
      setInviting(false);
    }
  }
  return (
    <Resource<Person>
      key={search}
      api={api}
      path={`/admin/users?q=${encodeURIComponent(search)}`}
      revision={revision + invites}
      title="People"
      header={
        <>
          <Card title="Find an account">
            <Input
              label="Name or email"
              value={query}
              onChangeText={setQuery}
              maxLength={254}
            />
            <Button onPress={() => setSearch(query.trim())}>Search</Button>
          </Card>
          <Card title="Invite a staff administrator">
            <Text style={styles.meta}>
              Staff administrators have full workspace access, including account
              management.
            </Text>
            <Input
              label="Full name"
              value={name}
              onChangeText={setName}
              maxLength={120}
            />
            <Input
              label="Email address"
              value={email}
              onChangeText={setEmail}
              email
              maxLength={254}
            />
            <Button disabled={inviting} onPress={() => void invite()}>
              {inviting ? "Sending…" : "Send invitation"}
            </Button>
          </Card>
        </>
      }
      render={(person, mutate, busy) => (
        <Card title={person.name}>
          <Text style={styles.meta}>{person.email}</Text>
          <Text style={styles.meta}>
            {person.role === "admin" ? "Administrator" : "User"} ·{" "}
            {person.active ? "Active" : "Deactivated"}
          </Text>
          {person.id !== currentId && (
            <Button
              disabled={busy}
              onPress={() =>
                confirm(
                  person.active ? "Deactivate account?" : "Activate account?",
                  person.active
                    ? "This ends their sessions and blocks sign-in."
                    : "They’ll be able to sign in again.",
                  person.active ? "Deactivate" : "Activate",
                  () =>
                    void mutate(() =>
                      api.patch(`/admin/users/${person.id}`, {
                        active: !person.active,
                      }),
                    ),
                )
              }
            >
              {person.active ? "Deactivate" : "Activate"}
            </Button>
          )}
        </Card>
      )}
    />
  );
}

export function AdminWorkspace({
  api,
  tab,
  setTab,
  close,
  currentId,
  revision,
  openCar,
  onInventoryUpdated,
  openChat,
  editCar,
}: {
  api: ApiClient;
  tab: AdminSection;
  setTab: (tab: AdminSection) => void;
  close: () => void;
  currentId: string;
  revision: number;
  openCar: (car: Listing) => void;
  onInventoryUpdated: () => void;
  openChat: (id: string, title: string) => void;
  editCar: (car: Listing) => void;
}) {
  useEffect(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => listener.remove();
  }, [close]);

  const [overview, setOverview] = useState<Overview | null>(null);
  const [overviewError, setOverviewError] = useState("");
  const [overviewReload, reloadOverview] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setOverviewError("");
    void api
      .request<Overview>("/admin/overview", { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setOverview(result);
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted)
          setOverviewError(
            userErrorMessage(e, "We couldn’t load the overview."),
          );
      });
    return () => controller.abort();
  }, [api, revision, overviewReload]);

  return (
    <SafeAreaView
      edges={["top", "right", "bottom", "left"]}
      style={styles.screen}
      accessibilityViewIsModal
    >
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>
            Admin workspace
          </Text>
          <Button onPress={close}>Done</Button>
        </View>
        <View style={styles.tabs}>
          {tabs.map((section) => (
            <Button
              key={section}
              selected={section === tab}
              badge={
                section === "inventory"
                  ? overview?.pending
                  : section === "reports"
                    ? overview?.reportsOpen
                    : undefined
              }
              badgeLabel={section === "reports" ? "open reports" : undefined}
              onPress={() => setTab(section)}
            >
              {sections[section]}
            </Button>
          ))}
        </View>
        {tab === "overview" && (
          <View style={styles.content}>
            {overview ? (
              <Card title="Marketplace overview">
                <Text style={styles.meta}>
                  Awaiting review · {overview.pending}
                </Text>
                <Text style={styles.meta}>
                  Live listings · {overview.published}
                </Text>
                <Text style={styles.meta}>
                  Business applications · {overview.businessPending}
                </Text>
                <Text style={styles.meta}>
                  Registered users · {overview.users}
                </Text>
                <Text style={styles.meta}>
                  Total enquiries · {overview.leads}
                </Text>
              </Card>
            ) : !overviewError ? (
              <ActivityIndicator color={brand.primary} />
            ) : null}
            {!!overviewError && (
              <>
                <Text accessibilityRole="alert" style={styles.error}>
                  {overviewError}
                </Text>
                <Button onPress={() => reloadOverview((value) => value + 1)}>
                  Try again
                </Button>
              </>
            )}
          </View>
        )}
        {tab === "inventory" && (
          <Resource<Listing>
            api={api}
            path="/admin/listings"
            revision={revision}
            title="All inventory"
            onRefresh={() => reloadOverview((value) => value + 1)}
            render={(car, mutate, busy) => (
              <Card
                title={`${car.year} ${car.make} ${car.model}`}
                onTitlePress={() => openCar(car)}
              >
                <Text style={styles.meta}>
                  {money(car.price)} ·{" "}
                  {car.paidUntil && Date.parse(car.paidUntil) <= Date.now()
                    ? "Expired"
                    : car.status}
                  {car.featured ? " · Featured" : ""}
                </Text>
                <Text style={styles.meta}>
                  {car.sellerName} · {car.phone}
                </Text>
                <Button onPress={() => openCar(car)}>View listing</Button>
                <AdminListingActions
                  {...{ car, api, busy, editCar, currentId }}
                  mutate={(request) =>
                    mutate(async () => {
                      await request();
                      onInventoryUpdated();
                    })
                  }
                />
              </Card>
            )}
          />
        )}
        {tab === "leads" && (
          <Resource<Lead>
            api={api}
            path="/admin/leads"
            revision={revision}
            title="All enquiries"
            render={(lead, mutate, busy) => (
              <Card title={`${lead.year} ${lead.make} ${lead.model}`}>
                <Text style={styles.meta}>
                  {lead.name} · {lead.status}
                </Text>
                <Text style={styles.meta}>
                  {lead.phone} · {lead.email}
                </Text>
                <Text style={styles.meta}>{lead.message}</Text>
                <View style={styles.actions}>
                  <Button
                    onPress={() =>
                      openChat(
                        lead.id,
                        `${lead.year} ${lead.make} ${lead.model}`,
                      )
                    }
                  >
                    Open chat
                  </Button>
                  <Button onPress={() => contact(`tel:${lead.phone}`)}>
                    Call
                  </Button>
                  <Button onPress={() => contact(`mailto:${lead.email}`)}>
                    Email
                  </Button>
                  {(["new", "contacted", "closed"] as const)
                    .filter((status) => status !== lead.status)
                    .map((status) => (
                      <Button
                        key={status}
                        disabled={busy}
                        onPress={() =>
                          void mutate(() =>
                            api.patch(`/admin/leads/${lead.id}`, { status }),
                          )
                        }
                      >
                        {`Mark ${status}`}
                      </Button>
                    ))}
                </View>
              </Card>
            )}
          />
        )}
        {tab === "businesses" && (
          <Resource<BusinessApplication>
            api={api}
            path="/admin/businesses"
            revision={revision}
            title="Business applications"
            render={(application, mutate, busy) => (
              <BusinessCard {...{ application, api, mutate, busy }} />
            )}
          />
        )}
        {tab === "users" && <People {...{ api, revision, currentId }} />}
        {tab === "reports" && (
          <Resource<ContentReport>
            api={api}
            path="/admin/reports"
            revision={revision}
            title="Content reports"
            onRefresh={() => reloadOverview((value) => value + 1)}
            render={(entry, mutate, busy) => (
              <Card title={`${entry.reason} · ${entry.kind}`}>
                <Text style={styles.meta}>
                  {entry.status} ·{" "}
                  {new Date(entry.createdAt).toLocaleDateString("en-ZA")}
                </Text>
                <Text style={styles.meta}>
                  Reported by {entry.reporterName}
                  {entry.subjectName ? ` · About ${entry.subjectName}` : ""}
                </Text>
                {!!entry.snapshot && (
                  <Text style={styles.meta}>{entry.snapshot}</Text>
                )}
                {!!entry.details && (
                  <Text style={styles.meta}>{entry.details}</Text>
                )}
                <View style={styles.actions}>
                  <Button
                    onPress={() => {
                      void api
                        .get<{ listing: Listing }>(
                          `/listings/${entry.listingId}`,
                        )
                        .then(({ listing }) => openCar(listing))
                        .catch((e) =>
                          Alert.alert(
                            "Listing unavailable",
                            userErrorMessage(e),
                          ),
                        );
                    }}
                  >
                    View listing
                  </Button>
                  {!!entry.leadId && (
                    <Button
                      onPress={() =>
                        openChat(entry.leadId!, "Reported conversation")
                      }
                    >
                      View conversation
                    </Button>
                  )}
                  {!!entry.subjectId && (
                    <Button onPress={() => setTab("users")}>Open People</Button>
                  )}
                </View>
                {entry.status === "open" && (
                  <View style={styles.actions}>
                    {entry.kind !== "user" && (
                      <Button
                        disabled={busy}
                        onPress={() =>
                          confirm(
                            "Remove reported content?",
                            "The content will be removed from public listings or from the conversation.",
                            "Remove content",
                            () =>
                              void mutate(() =>
                                api.patch(`/admin/reports/${entry.id}`, {
                                  action: "remove-content",
                                }),
                              ),
                            true,
                          )
                        }
                      >
                        Remove content
                      </Button>
                    )}
                    <Button
                      disabled={busy}
                      onPress={() =>
                        void mutate(() =>
                          api.patch(`/admin/reports/${entry.id}`, {
                            action: "resolve",
                          }),
                        )
                      }
                    >
                      Resolve
                    </Button>
                    <Button
                      disabled={busy}
                      onPress={() =>
                        void mutate(() =>
                          api.patch(`/admin/reports/${entry.id}`, {
                            action: "dismiss",
                          }),
                        )
                      }
                    >
                      Dismiss
                    </Button>
                  </View>
                )}
              </Card>
            )}
          />
        )}
        {tab === "audit" && (
          <Resource<Activity>
            api={api}
            path="/admin/audit"
            revision={revision}
            title="Activity log"
            render={(event) => (
              <Card title={event.action}>
                <Text style={styles.meta}>
                  {event.actor || "Deleted account"} ·{" "}
                  {new Date(event.created_at).toLocaleString("en-ZA")}
                </Text>
              </Card>
            )}
          />
        )}
        {tab === "payments" && (
          <Resource<Payment>
            api={api}
            path="/admin/payments"
            revision={revision}
            title="Payment history"
            render={(order) => (
              <Card title={order.name}>
                <Text style={styles.meta}>
                  {money(order.amount)} · {order.status}
                </Text>
                <Text style={styles.meta}>{order.id}</Text>
                {!!order.error && (
                  <Text style={styles.error}>{order.error}</Text>
                )}
              </Card>
            )}
          />
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    ...StyleSheet.absoluteFill,
    backgroundColor: brand.background,
    zIndex: 5,
  },
  flex: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  title: {
    color: brand.primary,
    flexShrink: 1,
    fontSize: 24,
    fontWeight: "700",
  },
  heading: { color: brand.primary, fontSize: 17, fontWeight: "600" },
  listingTitle: { textDecorationLine: "underline" },
  tabs: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    paddingHorizontal: 20,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#303030",
  },
  content: {
    padding: 20,
    gap: 12,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
  },
  card: {
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: "#303030",
    backgroundColor: "#151515",
    borderRadius: 8,
  },
  field: { gap: 6 },
  meta: { color: "#c0c0ba", fontSize: 14 },
  error: { color: "#f68d80" },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
  button: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    justifyContent: "center",
    minHeight: 44,
    borderWidth: 1,
    borderColor: "#585858",
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  buttonText: { color: brand.primary, fontSize: 13, fontWeight: "600" },
  reviewBadge: {
    color: "#fff",
    backgroundColor: "#923629",
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    fontSize: 11,
    fontWeight: "700",
  },
  selected: { backgroundColor: brand.primary, borderColor: brand.primary },
  selectedText: { color: brand.background },
  disabled: { opacity: 0.5 },
  input: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: "#585858",
    borderRadius: 6,
    color: brand.primary,
    padding: 10,
    fontSize: 16,
  },
});
