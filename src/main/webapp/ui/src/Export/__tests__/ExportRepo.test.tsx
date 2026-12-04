import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import fc, { type Arbitrary } from "fast-check";
import { describe, expect, test, vi } from "vitest";
import { mkValidator } from "../../util/Validator";
import ExportRepo from "../ExportRepo";
import funders from "./funders.json";
import repoConfig from "./repoConfig.json";
import repoList from "./repoList.json";
import zenodoRepoList from "./zenodoRepoList.json";
import "@/__tests__/__mocks__/matchMedia";
import { DEFAULT_STATE } from "@/Export/constants";
import type { Tag } from "../repositories/Tags";

type DMP = {
  dmpUserInternalId: number;
  dmpTitle: string;
  dmpId: string;
};

window.fetch = vi.fn(() =>
  Promise.resolve({
    status: 200,
    ok: true,
    json: () => Promise.resolve(funders),
  } as Response),
);
const props = {
  repoList: repoList.map((repo) => ({
    ...repo,
    repoCfg: -1,
  })),
  state: DEFAULT_STATE,
  repoDetails: repoConfig,
  validator: mkValidator(),
  updateRepoConfig: () => {},
  fetchTags: vi.fn().mockResolvedValue([] as Array<Tag>),
};
describe("ExportRepo", () => {
  test("Should display selection message", async () => {
    render(<ExportRepo {...props} />);
    await waitFor(() => {
      expect(props.fetchTags).toHaveBeenCalled();
    });
    expect(screen.getByText("workspace:export.repositories.choiceLabel")).toBeInTheDocument();
  });
  test("Should display repository list with two repositories", async () => {
    render(<ExportRepo {...props} />);
    await waitFor(() => {
      expect(props.fetchTags).toHaveBeenCalled();
    });
    expect(screen.getByText("Repository 1")).toBeInTheDocument();
    expect(screen.getByText("Repository 2")).toBeInTheDocument();
  });

  test("Should have first repository in list selected", async () => {
    render(<ExportRepo {...props} />);
    await waitFor(() => {
      expect(props.fetchTags).toHaveBeenCalled();
    });
    const repo1RadioButton = screen.getByTestId<HTMLInputElement>("radio-button-app.repo1");
    expect(repo1RadioButton).toBeChecked();
  });

  test("propagates a DMP selection immediately to the repository configuration", async () => {
    const user = userEvent.setup();
    const updateRepoConfig = vi.fn();
    const dmp = { dmpUserInternalId: 42, dmpTitle: "Plan", dmpId: "plan-42" };
    render(
      <ExportRepo
        {...props}
        repoList={[{ ...zenodoRepoList[0], linkedDMPs: [dmp], repoCfg: -1 }]}
        updateRepoConfig={updateRepoConfig}
      />,
    );

    await user.click(await screen.findByRole("checkbox", { name: "workspace:export.repositories.dmp.associateLabel" }));
    await user.click(
      within(await screen.findByRole("table")).getByRole("checkbox", {
        name: "apps:dmpIntegrations.dialog.selectPlanLabel",
      }),
    );

    expect(updateRepoConfig).toHaveBeenLastCalledWith(expect.objectContaining({ selectedDMPs: [42] }));
  });

  test("restores the displayed license from the saved repository configuration", async () => {
    const figshareRepo = {
      ...repoList[0],
      repoName: "app.figshare",
      repoCfg: -1,
      license: {
        ...repoList[0].license,
        licenses: [
          {
            licenseDefinition: { name: "CC-0", url: "https://example.com/cc0" },
            defaultLicense: false,
          },
          {
            licenseDefinition: { name: "CC-BY", url: "https://example.com/cc-by" },
            defaultLicense: false,
          },
        ],
      },
    };
    render(
      <ExportRepo
        {...props}
        repoList={[figshareRepo]}
        repoDetails={{
          ...repoConfig,
          selectedDMPs: [],
          meta: { ...repoConfig.meta, licenseName: "CC-BY", licenseUrl: "https://example.com/cc-by" },
        }}
      />,
    );

    expect(
      await screen.findByRole("combobox", { name: "workspace:export.repositories.figshare.license" }),
    ).toHaveTextContent("CC-BY");
  });
  const arbListOfDMPs = (n: number): Arbitrary<Array<DMP>> =>
    fc.array(
      fc.record<DMP>({
        dmpUserInternalId: fc.nat(),
        dmpTitle: fc.string(),
        dmpId: fc.string(),
      }),
      { maxLength: n, minLength: n },
    );
  const arbSetOfIndexes = (min: number, max: number): Arbitrary<Set<number>> =>
    fc
      .uniqueArray(fc.nat(max - 1), { minLength: min, maxLength: max })

      .map((arr) => new Set(arr));
  test(
    "If chosen repository is Zenodo and more than 1 DMP is selected then a warning should be shown.",
    async () => {
      await fc.assert(
        fc
          .asyncProperty(
            // limit of 10 DMPs is set to cap memory usage
            fc
              .integer({ min: 2, max: 10 })
              .chain((n) => fc.tuple<[Set<number>, Array<DMP>]>(arbSetOfIndexes(2, n), arbListOfDMPs(n)))
              .filter(([, linkedDMPs]) => {
                const ids = new Set(linkedDMPs.map((dmp) => dmp.dmpUserInternalId));
                return ids.size === linkedDMPs.length;
              }),
            async ([indexes, linkedDMPs]) => {
              const generatedRepoList = [{ ...zenodoRepoList[0], linkedDMPs, repoCfg: -1 }];
              render(
                <ExportRepo
                  repoDetails={props.repoDetails}
                  repoList={generatedRepoList}
                  state={DEFAULT_STATE}
                  updateRepoConfig={() => {}}
                  validator={mkValidator()}
                  fetchTags={props.fetchTags}
                />,
              );
              await waitFor(() => {
                expect(props.fetchTags).toHaveBeenCalled();
              });
              const repoChoice = await screen.findByRole("radiogroup", {
                name: "workspace:export.repositories.labels.choice",
              });
              expect(
                await within(repoChoice).findByRole("radio", {
                  name: "Zenodo",
                }),
              ).toBeChecked();
              fireEvent.click(
                await screen.findByRole("checkbox", {
                  name: "workspace:export.repositories.dmp.associateLabel",
                }),
              );

              const dmpTable = await screen.findByRole("table");
              (
                await within(dmpTable).findAllByRole("checkbox", {
                  name: "apps:dmpIntegrations.dialog.selectPlanLabel",
                })
              ).forEach((c, i) => {
                if (indexes.has(i)) fireEvent.click(c);
              });
              expect(await screen.findByRole("alert")).toHaveTextContent(
                "workspace:export.repositories.dmp.zenodoLimit",
              );
            },
          )
          .beforeEach(() => {
            cleanup();
            props.fetchTags.mockClear();
          }),
        { numRuns: 1 },
      );
    },
    30 * 1000,
  );
});
