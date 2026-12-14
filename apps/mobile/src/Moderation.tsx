import { useEffect, useState } from "react";
import {
  Alert,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  parseForm,
  reportFormSchema,
  reportReasons,
  userErrorMessage,
  type ApiClient,
  type BlockedUser,
  type ContentReport,
} from "@autocars/core";

export type ReportTarget = {
  path: string;
  kind: ContentReport["kind"];
  label: string;
  messageId?: string;
};

export function ReportButton({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, disabled && styles.disabled]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

export function ReportForm({
  api,
  target,
  close,
}: {
  api: ApiClient;
  target: ReportTarget;
  close: () => void;
}) {
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit() {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await api.post(target.path, {
        ...parseForm(reportFormSchema, { reason, details }),
        kind: target.kind,
        messageId: target.messageId,
      });
      close();
      Alert.alert("Report sent", "AutoCars will review your report.");
    } catch (e) {
      setError(userErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.heading}>
        {target.label}
      </Text>
      {reportReasons.map((value) => (
        <Pressable
          key={value}
          accessibilityRole="radio"
          accessibilityState={{ checked: reason === value }}
          onPress={() => setReason(value)}
          style={[styles.button, reason === value && styles.selected]}
        >
          <Text style={styles.buttonText}>{value}</Text>
        </Pressable>
      ))}
      <TextInput
        accessibilityLabel="Additional details (optional)"
        placeholder="Additional details (optional)"
        placeholderTextColor="#a4a4a2"
        maxLength={500}
        multiline
        value={details}
        onChangeText={setDetails}
        style={styles.input}
      />
      {!!error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <View style={styles.row}>
        <ReportButton
          label="Send report"
          disabled={busy || !reason}
          onPress={submit}
        />
        <ReportButton label="Cancel" disabled={busy} onPress={close} />
      </View>
    </View>
  );
}

export function confirmBlock(onConfirm: () => void) {
  Alert.alert(
    "Block this user?",
    "You won’t be able to message each other. You can manage blocked accounts in Account.",
    [
      { text: "Cancel", style: "cancel" },
      { text: "Block", style: "destructive", onPress: onConfirm },
    ],
  );
}

export function BlockedAccounts({ api }: { api: ApiClient }) {
  const [people, setPeople] = useState<BlockedUser[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    void api
      .request<{ items: BlockedUser[] }>("/me/blocks", {
        signal: controller.signal,
      })
      .then(({ items }) => {
        if (!controller.signal.aborted) {
          setPeople(items);
          setLoaded(true);
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(userErrorMessage(e));
      });
    return () => controller.abort();
  }, [api, revision]);

  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.heading}>
        Blocked accounts
      </Text>
      {!!error && (
        <>
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
          <ReportButton
            label="Try again"
            onPress={() => setRevision((value) => value + 1)}
          />
        </>
      )}
      {!error && !people.length && (
        <Text style={styles.buttonText}>
          {loaded ? "No blocked accounts." : "Loading blocked accounts…"}
        </Text>
      )}
      {people.map((person) => (
        <View key={person.id} style={styles.row}>
          <Text style={styles.buttonText}>{person.name}</Text>
          <ReportButton
            label="Unblock"
            disabled={busy}
            onPress={async () => {
              setBusy(true);
              try {
                await api.delete(`/me/blocks/${person.id}`);
                setPeople((previous) =>
                  previous.filter(({ id }) => id !== person.id),
                );
              } catch (e) {
                Alert.alert("Couldn’t unblock account", userErrorMessage(e));
              } finally {
                setBusy(false);
              }
            }}
          />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { backgroundColor: "#171717", padding: 14, borderRadius: 12, gap: 8 },
  heading: { color: "#f5f5f3", fontWeight: "700", fontSize: 17 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  button: {
    borderWidth: 1,
    borderColor: "#666",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    minHeight: 38,
    justifyContent: "center",
  },
  selected: { backgroundColor: "#454545", borderColor: "#f5f5f3" },
  buttonText: { color: "#f5f5f3", fontSize: 13 },
  disabled: { opacity: 0.5 },
  input: {
    color: "#f5f5f3",
    minHeight: 56,
    padding: 10,
    borderWidth: 1,
    borderColor: "#666",
    borderRadius: 8,
  },
  error: { color: "#ffb1ae" },
});
