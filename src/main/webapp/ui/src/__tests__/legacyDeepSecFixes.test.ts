import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const __dirname = dirname(fileURLToPath(import.meta.url));
const scriptsRoot = resolve(__dirname, "../../../scripts");

type UploadSourceData = {
  originalFiles: Array<{ name: string; size: number }>;
  files: Array<{ name: string; size: number }>;
};
type UploadResultData = { result: { data: Record<string, unknown> } };
type UploadCallbacks = {
  add: (event: unknown, data: UploadSourceData) => void;
  done: (event: unknown, data: UploadResultData) => void;
};
type CommentDialogConfig = { buttons: Record<string, (this: unknown) => void> };
type MockXhr = { done: () => MockXhr; fail: (callback: () => void) => MockXhr };
type MockRequest = {
  done: (callback: (response: unknown) => void) => MockRequest;
  fail: (callback: () => void) => MockRequest;
};
type SettingInput = {
  val: (...values: string[]) => string | SettingInput;
  show: () => SettingInput;
};
type CommentEditor = {
  data: (key: string) => string;
  dialog: (options: Record<string, unknown> | string) => CommentEditor;
};
type ServerLabel = {
  css: () => ServerLabel;
  text: (value: string) => ServerLabel;
};
type LinkWrapper = {
  find: (selector: string) => { length: number } | { click: (callback: () => void) => void };
  attr: (name: string) => string;
  append: (value: unknown) => LinkWrapper;
};

function noOpQuery() {
  return new Proxy(
    {},
    {
      get(_target, property) {
        if (property === "length") return 0;
        return () => noOpQuery();
      },
    },
  );
}

function loadCoreEditor(sandbox: Record<string, unknown> = {}): Record<string, unknown> {
  const jquery = (selector: unknown) => (typeof selector === "function" ? undefined : noOpQuery());
  const providedWindow = (sandbox.window ?? {}) as Record<string, unknown>;
  const providedRs = (sandbox.RS ?? {}) as Record<string, unknown>;
  const context = {
    $: jquery,
    document: {},
    console,
    ...sandbox,
    window: { addEventListener: () => {}, ...providedWindow },
    RS: {
      msg: (key: string) => key,
      checkToolbarDividers: () => {},
      switchToJQueryUIButton: () => {},
      ...providedRs,
    },
  };
  runInNewContext(readFileSync(resolve(scriptsRoot, "pages/coreEditor.js"), "utf8"), context);
  return context as Record<string, unknown>;
}

describe("legacy DeepSec fixes", () => {
  it("builds notebook links with an encoded query separator and stops OAuth polling", () => {
    let poll: (() => void) | undefined;
    let timeout: (() => void) | undefined;
    let timeoutDelay: number | undefined;
    const clearedIntervals: unknown[] = [];
    const clearedTimeouts: unknown[] = [];
    const jquery = (selector: unknown) => (typeof selector === "function" ? undefined : noOpQuery());
    Object.assign(jquery, { fn: { button: () => {} } });
    const sandbox: Record<string, unknown> = {
      window: {
        RS: {},
        setInterval: (callback: () => void) => {
          poll = callback;
          return "poll-id";
        },
        clearInterval: (id: unknown) => clearedIntervals.push(id),
        setTimeout: (callback: () => void, delay: number) => {
          timeout = callback;
          timeoutDelay = delay;
          return "timeout-id";
        },
        clearTimeout: (id: unknown) => clearedTimeouts.push(id),
      },
      $: jquery,
      document: {},
      URLSearchParams,
    };
    runInNewContext(readFileSync(resolve(scriptsRoot, "global.js"), "utf8"), sandbox);

    sandbox.settingsKey = "a&b =c";
    const getDocumentViewUrl = sandbox.getDocumentViewUrl as (
      notebookId: string,
      recordId: undefined,
      grandParentId: undefined,
      withSettingsKey: boolean,
    ) => string;
    expect(getDocumentViewUrl("17", undefined, undefined, true)).toBe("/notebookEditor/17?settingsKey=a%26b+%3Dc");

    const closedWindow = { closed: true };
    const rs = sandbox.RS as {
      openOauthAuthorizationWindow: (url: string, redirectUri: string, selector: string, onSuccess: () => void) => void;
    };
    sandbox.openInNewWindowStub = () => ({
      done: (callback: (authWindow: typeof closedWindow) => void) => callback(closedWindow),
    });
    runInNewContext("RS.openInNewWindow = openInNewWindowStub;", sandbox);
    rs.openOauthAuthorizationWindow("/authorize", "/return", ".success", () => {});
    poll?.();

    expect(clearedIntervals).toEqual(["poll-id"]);
    expect(clearedTimeouts).toEqual(["timeout-id"]);

    const openWindow = { closed: false };
    sandbox.openInNewWindowStub = () => ({
      done: (callback: (authWindow: typeof openWindow) => void) => callback(openWindow),
    });
    runInNewContext("RS.openInNewWindow = openInNewWindowStub;", sandbox);
    rs.openOauthAuthorizationWindow("/authorize", "/return", ".success", () => {});
    timeout?.();
    expect(timeoutDelay).toBe(5 * 60 * 1000);
    expect(clearedIntervals).toEqual(["poll-id", "poll-id"]);
  });

  it("inserts external server labels as text nodes", () => {
    const sandbox = loadCoreEditor();
    const serverUrl = "https://example.test/<img src=x onerror=alert(1)>/globalId/42";
    const linkElement = {};
    const appended: unknown[] = [];
    let labelText = "";
    const serverLabel: ServerLabel = {
      css: () => serverLabel,
      text: (value: string) => {
        labelText = value;
        return serverLabel;
      },
    };
    const link: LinkWrapper = {
      find: (selector: string) => (selector === "button.linkedRecordInfoAction" ? { length: 0 } : { click: () => {} }),
      attr: () => serverUrl,
      append: (value: unknown) => {
        appended.push(value);
        return link;
      },
    };
    (sandbox.document as { createTextNode: (text: string) => unknown }).createTextNode = (text: string) => ({
      nodeType: 3,
      textContent: text,
    });
    (sandbox as { $: (selector: unknown) => unknown }).$ = (selector: unknown) => {
      if (selector === linkElement) return link;
      if (selector === "<span>") return serverLabel;
      return noOpQuery();
    };
    sandbox.RS = { msg: (_key: string, value: string) => `Linked at ${value}` };

    const updateInternalLinks = sandbox.updateInternalLinks as (links: {
      each: (callback: (this: unknown) => void) => void;
    }) => void;
    updateInternalLinks({ each: (callback) => callback.call(linkElement) });

    expect(labelText).toBe("Linked at https://example.test/<img src=x onerror=alert(1)>");
    expect(appended[0]).toEqual({ nodeType: 3, textContent: " " });
    expect(appended[1]).toBe(serverLabel);
    expect(appended.filter((value) => typeof value === "string")).toEqual([
      "<img class='linkedRecordInfoAction' src='/images/info.svg'/>",
    ]);
  });

  it("escapes filenames before upload messages reach the HTML-rendering progress bar", () => {
    let uploadOptions: Record<string, unknown> | undefined;
    const messageArguments: unknown[][] = [];
    const confirmationMessages: string[] = [];
    const jquery = (selector: unknown) => {
      if (selector === "#file-upload") {
        return { fileupload: (options: Record<string, unknown>) => (uploadOptions = options) };
      }
      return { on: () => {} };
    };
    const sandbox: Record<string, unknown> = {
      $: jquery,
      document: {},
      RS_MAX_FILE_SIZE: 100,
      RS: {
        msg: (key: string, ...args: unknown[]) => {
          messageArguments.push([key, ...args]);
          return `${key}: ${args.join(" ")}`;
        },
        escapeHtml: (value: unknown) =>
          String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;"),
        humanFileSize: (size: number) => String(size),
        confirm: (message: string) => confirmationMessages.push(message),
      },
      console,
    };
    runInNewContext(readFileSync(resolve(scriptsRoot, "pages/gallery/galleryFileUpload.js"), "utf8"), sandbox);
    const progressBar = { hide: () => {}, message: () => {}, show: () => {}, showProgress: () => {} };
    const setUpFileUpload = sandbox.setUpFileUpload as (options: Record<string, unknown>) => void;
    setUpFileUpload({
      url: "/upload",
      fileChooserId: "#file-upload",
      cancelButtonId: "#cancel-upload",
      progressFunction: progressBar,
    });

    const filename = "<img src=x onerror=alert(1)>";
    (uploadOptions?.add as UploadCallbacks["add"] | undefined)?.(
      {},
      {
        originalFiles: [{ name: filename, size: 101 }],
        files: [{ name: filename, size: 101 }],
      },
    );
    (uploadOptions?.done as UploadCallbacks["done"] | undefined)?.(
      {},
      {
        result: { data: { name: filename } },
      },
    );

    expect(confirmationMessages[0]).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(messageArguments).toContainEqual([
      "legacyjs.gallery.fileTooBig",
      "&lt;img src=x onerror=alert(1)&gt;",
      "101",
      "100",
    ]);
    expect(messageArguments).toContainEqual(["legacyjs.gallery.uploaded", "&lt;img src=x onerror=alert(1)&gt;"]);
  });

  it("checks the reply length in the clicked message row", () => {
    const document = {};
    const rowElement = {};
    const linkElement = {};
    let replyHandler: ((this: unknown, event: { preventDefault: () => void }) => void) | undefined;
    let clickedTextareaValue = "";
    let globalTextareaValue = "a".repeat(2001);
    const appriseMessages: string[] = [];
    const clickedTextarea = {
      val: (...values: string[]) => {
        if (values.length > 0) clickedTextareaValue = values[0];
        return clickedTextareaValue;
      },
    };
    const row = {
      find: (selector: string) => (selector === ".replyMessageArea" ? clickedTextarea : noOpQuery()),
      map: (callback: (index: number, item: unknown) => unknown) => {
        callback(0, rowElement);
        return { get: () => ["42"] };
      },
    };
    const link = {
      closest: () => row,
      parent: () => ({ append: () => {} }),
    };
    const jquery = (selector: unknown) => {
      if (selector === document) return { ready: (callback: () => void) => callback() };
      if (selector === "body") {
        return {
          on: (_event: string, target: string, callback: (event: unknown) => void) => {
            if (target === ".replyMsgLink") {
              replyHandler = callback as (this: unknown, event: { preventDefault: () => void }) => void;
            }
          },
        };
      }
      if (selector === "#messageDlg") return { dialog: () => {} };
      if (selector === linkElement) return link;
      if (selector === rowElement) return { attr: () => "message_42" };
      if (selector === row) return row;
      if (selector === ".replyMessageArea") {
        return {
          val: (...values: string[]) => {
            if (values.length > 0) globalTextareaValue = values[0];
            return globalTextareaValue;
          },
        };
      }
      return noOpQuery();
    };
    const sandbox: Record<string, unknown> = {
      $: jquery,
      document,
      RS: { msg: (key: string) => key },
      apprise: (message: string) => appriseMessages.push(message),
      createURL: (url: string) => url,
      doPoll: () => {},
    };
    runInNewContext(readFileSync(resolve(scriptsRoot, "pages/messaging/messages.js"), "utf8"), sandbox);

    const event = { preventDefault: () => {} };
    replyHandler?.call(linkElement, event);

    expect(appriseMessages).toEqual([]);
    expect(clickedTextareaValue).toBe("legacyjs.messaging.enterMessageHere");
    expect(globalTextareaValue).toHaveLength(2001);
  });

  it("renders autosaved plain field values through text content", () => {
    const maliciousText = "<img src=x onerror=alert(1)>";
    let renderedText = "";
    const field = {
      attr: () => "string",
      find: () => ({ val: () => {} }),
    };
    const jquery = (selector: string) => {
      if (selector === "#field_7") return field;
      if (selector === "#plainText_7") {
        return { text: (value: string) => (renderedText = value) };
      }
      return noOpQuery();
    };
    Object.assign(jquery, {
      each: (values: unknown[], callback: (index: number, value: unknown) => void) =>
        values.forEach((value, index) => {
          callback(index, value);
        }),
    });
    const sandbox: Record<string, unknown> = { $: jquery, document: {}, window: {}, RS: {}, console };
    runInNewContext(readFileSync(resolve(scriptsRoot, "pages/workspace/editor/documentView.js"), "utf8"), sandbox);

    const updateAutosavedFields = sandbox._updateAutosavedFields as (
      fields: Array<{ id: number; fieldData: string }>,
    ) => void;
    updateAutosavedFields([{ id: 7, fieldData: maliciousText }]);

    expect(renderedText).toBe(maliciousText);
  });

  it("loads the community value and blocks invalid permission choices", () => {
    type PropertiesResponse = Record<string, string>;
    let propertiesResponseCallback: ((response: PropertiesResponse) => void) | undefined;
    let selectedValue = "NOT_A_PERMISSION";
    let postCount = 0;
    const request: MockRequest = {
      done: (_callback: (response: unknown) => void) => request,
      fail: (_callback: () => void) => request,
    };
    let requestCount = 0;
    const jquery = () => noOpQuery();
    Object.assign(jquery, {
      get: () => {
        requestCount++;
        if (requestCount === 2) {
          return {
            done: (callback: (response: PropertiesResponse) => void) => {
              propertiesResponseCallback = callback;
              return request;
            },
            fail: (_callback: () => void) => request,
          };
        }
        return request;
      },
      each: (values: PropertiesResponse, callback: (key: string, value: string) => void) => {
        Object.entries(values).forEach(([key, value]) => {
          callback(key, value);
        });
      },
      when: () => new Promise<never>(() => {}),
      post: () => {
        postCount++;
        return request;
      },
    });
    const input: SettingInput = {
      val: (...values: string[]) => {
        if (values.length > 0) {
          selectedValue = values[0];
          return input;
        }
        return selectedValue;
      },
      show: () => input,
    };
    const settingRow = {
      data: (key: string) => (key === "name" ? "group_autosharing.available" : "Community sharing"),
      find: () => input,
      children: () => ({ toggle: () => {} }),
    };
    const appriseMessages: string[] = [];
    const sandbox: Record<string, unknown> = {
      $: jquery,
      RS: {
        communityId: 7,
        msg: (key: string) => key,
        ajaxFailed: () => {},
        blockPage: () => {},
        escapeHtml: (value: string) => value,
      },
      apprise: (message: string) => appriseMessages.push(message),
    };
    runInNewContext(readFileSync(resolve(scriptsRoot, "pages/system/community_settings_mod.js"), "utf8"), sandbox);

    (sandbox.loadSettingsFromServer as () => void)();
    propertiesResponseCallback?.({ "group_autosharing.available": "DENIED,ALLOWED" });
    (sandbox.editSetting as (row: unknown) => void)(settingRow);
    expect(selectedValue).toBe("DENIED");

    selectedValue = "NOT_A_PERMISSION";
    (sandbox.saveSetting as (row: unknown) => void)(settingRow);
    expect(appriseMessages).toEqual(["legacyjs.system.communitySettings.updateFailed"]);
    expect(postCount).toBe(0);
  });

  it("keeps choice labels and values as DOM properties", () => {
    class FakeElement {
      children: unknown[] = [];
      style: Record<string, string> = {};
      value = "";
      type = "";
      name = "";
      href = "";
      id = "";
      className = "";

      constructor(readonly tagName: string) {}

      append(...children: unknown[]) {
        this.children.push(...children);
      }
    }
    const document = {
      createElement: (tagName: string) => new FakeElement(tagName),
      createTextNode: (textContent: string) => ({ nodeType: 3, textContent }),
    };
    let addChoice: (() => void) | undefined;
    let choiceName = '"><img src=x onerror=alert(1)>';
    let listItem: FakeElement | undefined;
    const jquery = (selector: unknown) => {
      if (selector === "#addChoice") return { click: (callback: () => void) => (addChoice = callback) };
      if (selector === "#addChoiceName") {
        return {
          val: (...values: string[]) => {
            if (values.length > 0) choiceName = values[0];
            return choiceName;
          },
          focus: () => {},
        };
      }
      if (selector === "#choiceFields") {
        return {
          append: (node: FakeElement) => (listItem = node),
          sortable: () => {},
        };
      }
      return { click: () => {}, ready: () => {} };
    };
    const sandbox: Record<string, unknown> = { $: jquery, document, window: {}, RS: { msg: () => "Delete" } };
    runInNewContext(readFileSync(resolve(scriptsRoot, "pages/workspace/editor/form.js"), "utf8"), sandbox);

    (sandbox.fieldFormValidation as (field: string) => void)("Choice");
    addChoice?.();

    if (!listItem) throw new Error("Choice list item was not created");
    expect(listItem.children).toContainEqual({ nodeType: 3, textContent: ' "><img src=x onerror=alert(1)> ' });
    expect((listItem.children[0] as FakeElement).value).toBe('"><img src=x onerror=alert(1)>');
    expect((listItem.children[2] as FakeElement).value).toBe('"><img src=x onerror=alert(1)>');
  });

  it("limits synchronous comment saving to its request", () => {
    const editorElement = {};
    const document = {};
    let enableReadyCallbacks = false;
    let dialogOptions: CommentDialogConfig | undefined;
    let ajaxOptions: Record<string, unknown> | undefined;
    let closeCount = 0;
    const ajaxSetupCalls: unknown[] = [];
    const xhr: MockXhr = {
      done: () => xhr,
      fail: (callback: () => void) => {
        callback();
        return xhr;
      },
    };
    const editor: CommentEditor = {
      data: (key: string) => (key === "id" ? "comment-12" : "field-7"),
      dialog: (options: Record<string, unknown> | string) => {
        if (typeof options === "object") dialogOptions = options as CommentDialogConfig;
        if (options === "close") closeCount++;
        return editor;
      },
    };
    const jquery = (selector: unknown) => {
      if (selector === editorElement) return editor;
      if (selector === "#comment-editor") return editor;
      if (selector === "#commentText") return { val: () => "reply" };
      if (selector === document && enableReadyCallbacks) {
        return { ready: (callback: () => void) => callback() };
      }
      return noOpQuery();
    };
    Object.assign(jquery, {
      ajax: (options: Record<string, unknown>) => {
        ajaxOptions = options;
        return xhr;
      },
      ajaxSetup: (options: unknown) => ajaxSetupCalls.push(options),
    });
    const sandbox = loadCoreEditor({
      $: jquery,
      document,
      RS: {
        switchToBootstrapButton: () => {},
        msg: (key: string) => key,
        ajaxFailed: () => {},
      },
      createURL: (url: string) => url,
      apprise: () => {},
    });

    enableReadyCallbacks = true;
    (sandbox.initCommentDialog as () => void)();
    if (!dialogOptions) throw new Error("Comment dialog was not registered");
    const saveButton = Object.values(dialogOptions.buttons)[1];
    if (!saveButton) throw new Error("Comment dialog save handler was not registered");
    saveButton.call(editorElement);

    expect(ajaxOptions).toMatchObject({
      url: "/workspace/editor/structuredDocument/addComment",
      method: "POST",
      async: false,
      data: { comment: "reply", commentId: "comment-12", fieldId: "field-7" },
    });
    expect(ajaxSetupCalls).toEqual([]);
    expect(closeCount).toBe(0);
  });

  it("keeps synchronous form updates request-local when they fail", () => {
    const ajaxOptions: Record<string, unknown>[] = [];
    const ajaxSetupCalls: unknown[] = [];
    const xhr: MockXhr = {
      done: () => xhr,
      fail: (callback: () => void) => {
        callback();
        return xhr;
      },
    };
    const jquery = (selector: unknown) => (typeof selector === "function" ? undefined : noOpQuery());
    Object.assign(jquery, {
      ajax: (options: Record<string, unknown>) => {
        ajaxOptions.push(options);
        return xhr;
      },
      ajaxSetup: (options: unknown) => ajaxSetupCalls.push(options),
    });
    const sandbox: Record<string, unknown> = {
      $: jquery,
      document: {},
      window: {},
      RS: {
        msg: (key: string) => key,
        blockPage: () => {},
        unblockPage: () => {},
        ajaxFailed: () => {},
      },
      createURL: (url: string) => url,
      recordId: 99,
      console,
      setTimeout: () => 1,
      apprise: () => {},
    };
    runInNewContext(readFileSync(resolve(scriptsRoot, "pages/workspace/editor/form.js"), "utf8"), sandbox);

    (sandbox.unlockform as () => void)();
    (sandbox.updateForm as () => void)();
    (sandbox.abandonUpdateForm as () => void)();

    expect(ajaxOptions.map(({ async }) => async)).toEqual([false, false, false]);
    expect(ajaxSetupCalls).toEqual([]);
  });
});
