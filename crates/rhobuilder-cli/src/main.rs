//! `rhobuilder` — stable JSON CLI over the deterministic core.
//!
//! Exit codes: 0 success, 1 refusal/drift, 2 usage/config/identity, 3 missing pin or
//! dependency, 4 node unavailable, 5 gate failure, 6 unsafe key. Human output never leaks
//! into a `--json` envelope.

use std::collections::{BTreeMap, BTreeSet};
use std::io::{BufRead, Read};
use std::path::{Path, PathBuf};
use std::process::ExitCode;

use clap::{Args, Parser, Subcommand};
use rcash_sdk::rcash_chain::keystore::DevnetKeys;
use rcash_sdk::rcash_chain::rho_expr::RhoValue;
use rcash_sdk::Client as ChainClient;
use rhobuilder_chain::executor::{self, Executor, ExecutorConfig, InstallPlan, InstallReport};
use rhobuilder_chain::funding;
use rhobuilder_chain::keystore;
use rhobuilder_chain::wallet;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

#[derive(Debug, Parser)]
#[command(name = "rhobuilder", version, about = "Build rhovision dApps on rholo")]
struct Cli {
    /// Emit one JSON envelope on stdout.
    #[arg(long, global = true)]
    json: bool,

    /// Registry root (default: ./registry, or RHOBUILDER_REGISTRY).
    #[arg(
        long,
        global = true,
        env = "RHOBUILDER_REGISTRY",
        default_value = "registry"
    )]
    registry: PathBuf,

    /// Template root (default: ./templates/dapp, or RHOBUILDER_TEMPLATES).
    #[arg(
        long,
        global = true,
        env = "RHOBUILDER_TEMPLATES",
        default_value = "templates/dapp"
    )]
    templates: PathBuf,

    #[command(subcommand)]
    command: Command,
}

#[derive(Debug, Subcommand)]
enum Command {
    /// Print the product and version.
    Version,
    /// Read-only chain operations.
    Chain {
        #[command(subcommand)]
        command: ChainCommand,
    },
    /// Registry queries and pinned-commit drift.
    Registry {
        #[command(subcommand)]
        command: RegistryCommand,
    },
    /// Design validation and the reuse gate.
    Design {
        #[command(subcommand)]
        command: DesignCommand,
    },
    /// Public-testnet baseline planning (execution stays gated).
    Baseline {
        #[command(subcommand)]
        command: BaselineCommand,
    },
    /// Vendored Lean library operations.
    Formal {
        #[command(subcommand)]
        command: FormalCommand,
    },
    /// Plan or execute a generated app against a target network.
    Deploy {
        #[command(subcommand)]
        command: DeployCommand,
    },
    /// Local deploy wallet: create, import, unlock, balance and fund.
    Wallet {
        #[command(subcommand)]
        command: WalletCommand,
    },
    /// Read-only project status: scaffold, tests, model and deployments.
    Project {
        #[command(subcommand)]
        command: ProjectCommand,
    },
    /// Deterministic origin records for a generated project.
    Provenance {
        #[command(subcommand)]
        command: ProvenanceCommand,
    },
    /// Report acceptance -> arm -> test -> theorem traceability for a project.
    Trace {
        #[arg(long)]
        project: PathBuf,
        /// Fail unless every requirement and arm is mapped.
        #[arg(long)]
        strict: bool,
    },
    /// Record or verify a hash-bound review of a project.
    Review {
        #[command(subcommand)]
        command: ReviewCommand,
    },
    /// Evaluate a compiled-in project stage and write stage evidence.
    Stage {
        #[command(subcommand)]
        command: StageCommand,
    },
    /// Run the generated project's gates through its Makefile.
    Check {
        #[arg(long)]
        project: PathBuf,
        #[arg(long, default_value = "static")]
        profile: String,
        /// Persist the run to evidence/checks/<profile>.json.
        #[arg(long)]
        record: bool,
        /// Write the evidence record to this path instead of the default.
        #[arg(long)]
        out: Option<PathBuf>,
        /// Include raw gate output in the persisted record (off by default because it
        /// can contain local paths or accidental secrets).
        #[arg(long)]
        include_output: bool,
    },
    /// Plan or apply a new dApp skeleton.
    New {
        target: PathBuf,
        #[arg(long)]
        design: PathBuf,
        #[arg(long, default_value = "full")]
        template: String,
        /// Explicitly choose the default read-only plan; no files are written.
        /// `--apply` is required to write the skeleton.
        #[arg(long)]
        plan: bool,
        /// Write the skeleton.
        #[arg(long)]
        apply: bool,
        /// Allow a non-empty target or an absolute target outside the working directory.
        /// `..` components are always refused.
        #[arg(long)]
        force: bool,
        /// Mark a Vibe demo project: banner every code file and refuse deploy.
        #[arg(long)]
        demo: bool,
    },
}

#[derive(Debug, Subcommand)]
enum ChainCommand {
    /// Probe network identity and capabilities without signing or exploratory deploys.
    Probe {
        /// Network profile name under the registry (`devnet`, `testnet`, `mainnet`).
        #[arg(long, default_value = "testnet")]
        network: String,
    },
    /// Execute a signed term and return its reply (CLI-only; used by the app suites).
    Call {
        #[arg(long, default_value = "devnet")]
        network: String,
        #[arg(long)]
        keys: PathBuf,
        #[arg(long)]
        file: Option<PathBuf>,
        #[arg(long)]
        term: Option<String>,
        #[arg(long)]
        execute: bool,
        /// Sign the historical pre-D-1 preimage. Devnet only.
        #[arg(long)]
        legacy_signing: bool,
        #[arg(long)]
        allow_live: bool,
        #[arg(long)]
        confirm: Option<String>,
    },
    /// Read one deploy status by id.
    DeployStatus {
        #[arg(long, default_value = "devnet")]
        network: String,
        #[arg(long)]
        deploy_id: String,
    },
    /// Read the raw node status for the network.
    Status {
        #[arg(long, default_value = "devnet")]
        network: String,
    },
}

#[derive(Debug, Subcommand)]
enum ProjectCommand {
    /// Report the project's design, scaffold, test, model and deployment status.
    Status {
        #[arg(long)]
        project: PathBuf,
    },
}

#[derive(Debug, Subcommand)]
enum ReviewCommand {
    /// Aggregate the current checks and write evidence/review.json.
    Record {
        #[arg(long)]
        project: PathBuf,
        #[arg(long, default_value = "mvp")]
        scope: String,
        #[arg(long, default_value = "unknown")]
        author: String,
        #[arg(long, default_value = "unknown")]
        reviewer: String,
        /// Provider:model, recorded as self-attested metadata.
        #[arg(long)]
        model: Option<String>,
        #[arg(long)]
        out: Option<PathBuf>,
        /// Refuse a record that is incomplete, failing, or lacks distinct actors.
        #[arg(long)]
        strict: bool,
    },
    /// Recompute the subject hashes and report a stale or missing record.
    Verify {
        #[arg(long)]
        project: PathBuf,
        #[arg(long)]
        strict: bool,
    },
    /// Print the stored record and its staleness.
    Show {
        #[arg(long)]
        project: PathBuf,
    },
}

#[derive(Debug, Subcommand)]
enum StageCommand {
    /// Evaluate one stage and optionally write evidence/stage.json.
    Check {
        #[arg(long)]
        project: PathBuf,
        #[arg(long, default_value = "mvp")]
        stage: String,
        #[arg(long)]
        record: bool,
        #[arg(long)]
        strict: bool,
        #[arg(long)]
        source_root: Option<PathBuf>,
    },
}

#[derive(Debug, Subcommand)]
enum ProvenanceCommand {
    /// Recompute the project's origin hashes and report drift.
    Verify {
        #[arg(long)]
        project: PathBuf,
        /// Re-check external inputs (template, gate manifest, primitive origins) against
        /// a rhobuilder source checkout.
        #[arg(long)]
        strict: bool,
        #[arg(long)]
        source_root: Option<PathBuf>,
        /// Treat a change to a generated baseline file as a mismatch.
        #[arg(long)]
        strict_baseline: bool,
    },
    /// Write an adopted snapshot for a project this binary did not scaffold.
    Record {
        #[arg(long)]
        project: PathBuf,
        #[arg(long)]
        force: bool,
    },
}

#[derive(Debug, Args)]
struct DesignSourceArgs {
    /// Read the design from a file.
    #[arg(long, required_unless_present = "stdin", conflicts_with = "stdin")]
    path: Option<PathBuf>,
    /// Read the design JSON from stdin (bounded, in-memory; no file is written).
    #[arg(long)]
    stdin: bool,
}

#[derive(Debug, Subcommand)]
enum DesignCommand {
    /// Validate a design and run the reuse gate.
    Check {
        #[command(flatten)]
        source: DesignSourceArgs,
        /// Refuse warnings such as an override without evidence or a non-owed theorem
        /// without predicates.
        #[arg(long)]
        strict: bool,
    },
    /// Alias for check, used by the DSH tool.
    Validate {
        #[command(flatten)]
        source: DesignSourceArgs,
        #[arg(long)]
        strict: bool,
    },
    /// Alias for check; the JSON already carries the full design and reuse report.
    Report {
        #[command(flatten)]
        source: DesignSourceArgs,
        #[arg(long)]
        strict: bool,
    },
}

#[derive(Debug, Subcommand)]
enum BaselineCommand {
    /// Read-only plan: identity probe plus rendered vendored steps.
    Plan {
        #[arg(long, default_value = "testnet")]
        network: String,
        /// Comma-separated app subset (default: all five).
        #[arg(long)]
        apps: Option<String>,
    },
    /// Generate local ops keys (public report only; secrets are never printed).
    Keygen {
        #[arg(long, default_value = "devnet")]
        network: String,
        #[arg(long)]
        out: Option<PathBuf>,
        #[arg(long)]
        force: bool,
    },
    /// Fund the ops key: local validator on devnet, faucet plan/drip on testnet.
    Fund {
        #[arg(long, default_value = "devnet")]
        network: String,
        #[arg(long)]
        keys: PathBuf,
        /// Print the funding plan without moving value.
        #[arg(long)]
        plan: bool,
        /// Move value (devnet transfer; testnet requires live approval).
        #[arg(long)]
        execute: bool,
        #[arg(long)]
        allow_live: bool,
        #[arg(long)]
        confirm: Option<String>,
    },
    /// Read-only testnet campaign preflight: pins, roots, funding and blockers.
    Preflight {
        #[arg(long, default_value = "testnet")]
        network: String,
        /// Exit 1 when any blocker remains.
        #[arg(long)]
        strict: bool,
        /// Also report the project's stage gate and provenance.
        #[arg(long)]
        project: Option<PathBuf>,
        /// Probe the live identity and add its failures as blockers.
        #[arg(long)]
        probe: bool,
    },
    /// Read-only identity and catalog-claim verification.
    Verify {
        #[arg(long, default_value = "testnet")]
        network: String,
        /// Signed Root verification of every recorded app root.
        #[arg(long)]
        deep: bool,
        #[arg(long)]
        keys: Option<PathBuf>,
        /// Sign the historical pre-D-1 preimage. Devnet only.
        #[arg(long)]
        legacy_signing: bool,
        /// Required for a deep verification on a live network.
        #[arg(long)]
        allow_live: bool,
        #[arg(long)]
        confirm: Option<String>,
    },
    /// Execute (or dry-run) the vendored baseline in dependency order.
    Run {
        #[arg(long, default_value = "testnet")]
        network: String,
        #[arg(long)]
        keys: Option<PathBuf>,
        #[arg(long)]
        dry_run: bool,
        #[arg(long)]
        execute: bool,
        /// Sign the historical pre-D-1 preimage. Devnet only.
        #[arg(long)]
        legacy_signing: bool,
        #[arg(long)]
        allow_live: bool,
        #[arg(long)]
        confirm: Option<String>,
        #[arg(long)]
        apps: Option<String>,
        #[arg(long)]
        op_cache: Option<PathBuf>,
        #[arg(long, default_value_t = 10)]
        min_lock_blocks: i64,
    },
}

#[derive(Debug, Subcommand)]
enum DeployCommand {
    /// Read-only plan for the generated app's own contracts.
    Plan {
        #[arg(long)]
        project: PathBuf,
        #[arg(long, default_value = "devnet")]
        network: String,
        /// Write the plan envelope to this file for a later `deploy execute --plan`.
        #[arg(long)]
        out: Option<PathBuf>,
    },
    /// Execute or dry-run the generated app's own contracts.
    Execute {
        #[arg(long)]
        project: PathBuf,
        #[arg(long, default_value = "devnet")]
        network: String,
        /// Saved plan JSON produced by `deploy plan --out`.
        #[arg(long)]
        plan: Option<PathBuf>,
        #[arg(long)]
        dry_run: bool,
        #[arg(long)]
        execute: bool,
        #[arg(long, conflicts_with = "wallet")]
        keys: Option<PathBuf>,
        /// Encrypted wallet created by `rhobuilder wallet`; decrypts in-process.
        #[arg(long, conflicts_with = "keys")]
        wallet: Option<PathBuf>,
        /// Read the wallet password from stdin when --wallet is used.
        #[arg(long)]
        password_stdin: bool,
        /// Sign the historical pre-D-1 preimage. Devnet only.
        #[arg(long)]
        legacy_signing: bool,
        #[arg(long)]
        allow_live: bool,
        #[arg(long)]
        confirm: Option<String>,
        #[arg(long)]
        op_cache: Option<PathBuf>,
    },
}

#[derive(Debug, Subcommand)]
enum WalletCommand {
    /// Create an encrypted wallet with the full ops key set.
    Create {
        #[arg(long)]
        out: Option<PathBuf>,
        /// Read the wallet password from stdin (required; never pass it in argv).
        #[arg(long)]
        password_stdin: bool,
        #[arg(long)]
        force: bool,
    },
    /// Import a private key or an RWallet/MetaMask v3 keystore.
    Import {
        #[arg(long)]
        out: Option<PathBuf>,
        /// Read a JSON object with `password` plus `secret` or `keystore` from stdin.
        #[arg(long)]
        stdin: bool,
        #[arg(long)]
        force: bool,
    },
    /// Report the public deployer address without unlocking.
    Status {
        #[arg(long)]
        out: Option<PathBuf>,
    },
    /// Derive the REV address of an Ethereum account (read-only; no key).
    Address {
        /// Ethereum address, 0x-prefixed or bare 20-byte hex.
        #[arg(long)]
        eth: String,
    },
    /// Verify a wallet password. The process exits, so later commands still need
    /// --password-stdin; this does not persist an unlocked state.
    Unlock {
        #[arg(long)]
        out: Option<PathBuf>,
        #[arg(long)]
        password_stdin: bool,
    },
    /// Read the native REV balance of the deployer or any REV address.
    Balance {
        #[arg(long, default_value = "testnet")]
        network: String,
        #[arg(long)]
        out: Option<PathBuf>,
        /// Read an arbitrary REV address without unlocking a wallet.
        #[arg(long, conflicts_with = "address")]
        password_stdin: bool,
        #[arg(long, conflicts_with = "password_stdin")]
        address: Option<String>,
    },
    /// Request test REV: a one-click faucet by address, or devnet funding from
    /// the local validator (deploy wallet only). Mainnet is refused.
    Fund {
        #[arg(long, default_value = "testnet")]
        network: String,
        #[arg(long)]
        out: Option<PathBuf>,
        #[arg(long, conflicts_with = "address")]
        password_stdin: bool,
        /// Request the testnet faucet for any REV address. Devnet needs the
        /// deploy wallet's public key, so address-only devnet funding is refused.
        #[arg(long, conflicts_with = "password_stdin")]
        address: Option<String>,
        #[arg(long)]
        plan: bool,
        #[arg(long)]
        execute: bool,
        #[arg(long)]
        allow_live: bool,
        #[arg(long)]
        confirm: Option<String>,
    },
    /// Export the deployer key as a standard Web3 v3 keystore (ciphertext only).
    ExportKeystore {
        #[arg(long)]
        out: Option<PathBuf>,
        /// Write the V3 JSON to this mode-0600 file instead of returning it.
        #[arg(long)]
        keystore_out: Option<PathBuf>,
        #[arg(long)]
        password_stdin: bool,
    },
}

#[derive(Debug, Subcommand)]
enum FormalCommand {
    /// Verify the vendored RhoApp tree hash, flow obligations and Lean escapes.
    Check {
        #[arg(long)]
        project: PathBuf,
        /// Fail on an `owed` obligation.
        #[arg(long)]
        strict: bool,
    },
    /// Refresh the vendored RhoApp from a rhobuilder checkout.
    Sync {
        #[arg(long)]
        project: PathBuf,
        #[arg(long, default_value = ".")]
        source: PathBuf,
    },
}

#[derive(Debug, Subcommand)]
enum RegistryCommand {
    /// List primitives, optionally filtered by network, owner or kind.
    List {
        #[arg(long)]
        network: Option<String>,
        #[arg(long)]
        owner: Option<String>,
        #[arg(long)]
        kind: Option<String>,
    },
    /// Show one primitive by id.
    Get {
        #[arg(long)]
        id: String,
    },
    /// Show the reuse graph around a vertex.
    Graph {
        #[arg(long)]
        root: String,
        #[arg(long, default_value_t = 2)]
        depth: usize,
    },
    /// Compare the catalog with sibling repositories at their pinned commits.
    Drift {
        #[arg(long, default_value = ".")]
        source_root: PathBuf,
        /// Treat an unavailable pin or checkout as a failure.
        #[arg(long)]
        strict: bool,
    },
    /// Probe network identity and check the catalog's network claims.
    Verify {
        #[arg(long, default_value = "testnet")]
        network: String,
    },
    /// Report the mainnet activation prerequisites from files. Never contacts a node.
    Activation {
        #[arg(long, default_value = "mainnet")]
        network: String,
    },
}

#[tokio::main]
async fn main() -> ExitCode {
    let cli = Cli::parse();
    match cli.command {
        Command::Version => version(cli.json),
        Command::Chain { command } => match command {
            ChainCommand::Probe { network } => chain_probe(cli.json, &cli.registry, &network).await,
            ChainCommand::Call {
                network,
                keys,
                file,
                term,
                execute,
                legacy_signing,
                allow_live,
                confirm,
            } => {
                chain_call(
                    cli.json,
                    &cli.registry,
                    &network,
                    &keys,
                    file.as_deref(),
                    term.as_deref(),
                    execute,
                    legacy_signing,
                    allow_live,
                    confirm.as_deref(),
                )
                .await
            }
            ChainCommand::DeployStatus { network, deploy_id } => {
                chain_deploy_status(cli.json, &cli.registry, &network, &deploy_id).await
            }
            ChainCommand::Status { network } => {
                chain_status(cli.json, &cli.registry, &network).await
            }
        },
        Command::Design { command } => match command {
            DesignCommand::Check { source, strict }
            | DesignCommand::Validate { source, strict }
            | DesignCommand::Report { source, strict } => {
                design_check(cli.json, &cli.registry, &source, strict)
            }
        },
        Command::Baseline { command } => match command {
            BaselineCommand::Plan { network, apps } => {
                baseline_plan(cli.json, &cli.registry, &network, apps.as_deref()).await
            }
            BaselineCommand::Preflight {
                network,
                strict,
                project,
                probe,
            } => {
                baseline_preflight(
                    cli.json,
                    &cli.registry,
                    &network,
                    strict,
                    project.as_deref(),
                    probe,
                )
                .await
            }
            BaselineCommand::Keygen {
                network,
                out,
                force,
            } => baseline_keygen(cli.json, &network, out.as_deref(), force),
            BaselineCommand::Fund {
                network,
                keys,
                plan,
                execute,
                allow_live,
                confirm,
            } => {
                baseline_fund(
                    cli.json,
                    &cli.registry,
                    &network,
                    &keys,
                    plan,
                    execute,
                    allow_live,
                    confirm.as_deref(),
                )
                .await
            }
            BaselineCommand::Verify {
                network,
                deep,
                keys,
                legacy_signing,
                allow_live,
                confirm,
            } => {
                baseline_verify(
                    cli.json,
                    &cli.registry,
                    &network,
                    deep,
                    keys.as_deref(),
                    legacy_signing,
                    allow_live,
                    confirm.as_deref(),
                )
                .await
            }
            BaselineCommand::Run {
                network,
                keys,
                dry_run,
                execute,
                legacy_signing,
                allow_live,
                confirm,
                apps,
                op_cache,
                min_lock_blocks,
            } => {
                baseline_run(
                    cli.json,
                    &cli.registry,
                    &network,
                    keys.as_deref(),
                    dry_run,
                    execute,
                    legacy_signing,
                    allow_live,
                    confirm.as_deref(),
                    apps.as_deref(),
                    op_cache.as_deref(),
                    min_lock_blocks,
                )
                .await
            }
        },
        Command::Formal { command } => match command {
            FormalCommand::Check { project, strict } => formal_check(cli.json, &project, strict),
            FormalCommand::Sync { project, source } => formal_sync(cli.json, &project, &source),
        },
        Command::Project { command } => match command {
            ProjectCommand::Status { project } => project_status(cli.json, &cli.registry, &project),
        },
        Command::Trace { project, strict } => trace(cli.json, &project, strict),
        Command::Review { command } => match command {
            ReviewCommand::Record {
                project,
                scope,
                author,
                reviewer,
                model,
                out,
                strict,
            } => review_record(
                cli.json,
                &cli.registry,
                &project,
                &scope,
                &author,
                &reviewer,
                model.as_deref(),
                out.as_deref(),
                strict,
            ),
            ReviewCommand::Verify { project, strict } => review_verify(cli.json, &project, strict),
            ReviewCommand::Show { project } => review_show(cli.json, &project),
        },
        Command::Stage { command } => match command {
            StageCommand::Check {
                project,
                stage,
                record,
                strict,
                source_root,
            } => stage_check(
                cli.json,
                &cli.registry,
                &project,
                &stage,
                record,
                strict,
                source_root.as_deref(),
            ),
        },
        Command::Provenance { command } => match command {
            ProvenanceCommand::Verify {
                project,
                strict,
                source_root,
                strict_baseline,
            } => provenance_verify(
                cli.json,
                &project,
                strict,
                source_root.as_deref(),
                strict_baseline,
            ),
            ProvenanceCommand::Record { project, force } => {
                provenance_record(cli.json, &project, force)
            }
        },
        Command::Check {
            project,
            profile,
            record,
            out,
            include_output,
        } => check_project(
            cli.json,
            &project,
            &profile,
            record,
            out.as_deref(),
            include_output,
        ),
        Command::Deploy { command } => match command {
            DeployCommand::Plan {
                project,
                network,
                out,
            } => deploy_plan(cli.json, &cli.registry, &project, &network, out.as_deref()).await,
            DeployCommand::Execute {
                project,
                network,
                plan,
                dry_run,
                execute,
                keys,
                wallet,
                password_stdin,
                legacy_signing,
                allow_live,
                confirm,
                op_cache,
            } => {
                deploy_execute(
                    cli.json,
                    &cli.registry,
                    &project,
                    &network,
                    plan.as_deref(),
                    dry_run,
                    execute,
                    keys.as_deref(),
                    wallet.as_deref(),
                    password_stdin,
                    legacy_signing,
                    allow_live,
                    confirm.as_deref(),
                    op_cache.as_deref(),
                )
                .await
            }
        },
        Command::Wallet { command } => match command {
            WalletCommand::Create {
                out,
                password_stdin,
                force,
            } => wallet_create(cli.json, out.as_deref(), password_stdin, force),
            WalletCommand::Import { out, stdin, force } => {
                wallet_import(cli.json, out.as_deref(), stdin, force)
            }
            WalletCommand::Status { out } => wallet_status(cli.json, out.as_deref()),
            WalletCommand::Address { eth } => wallet_address(cli.json, &eth),
            WalletCommand::Unlock {
                out,
                password_stdin,
            } => wallet_unlock(cli.json, out.as_deref(), password_stdin),
            WalletCommand::Balance {
                network,
                out,
                password_stdin,
                address,
            } => {
                wallet_balance(
                    cli.json,
                    &cli.registry,
                    &network,
                    out.as_deref(),
                    password_stdin,
                    address.as_deref(),
                )
                .await
            }
            WalletCommand::Fund {
                network,
                out,
                password_stdin,
                address,
                plan,
                execute,
                allow_live,
                confirm,
            } => {
                wallet_fund(
                    cli.json,
                    &cli.registry,
                    &network,
                    out.as_deref(),
                    password_stdin,
                    address.as_deref(),
                    plan,
                    execute,
                    allow_live,
                    confirm.as_deref(),
                )
                .await
            }
            WalletCommand::ExportKeystore {
                out,
                keystore_out,
                password_stdin,
            } => wallet_export_keystore(
                cli.json,
                out.as_deref(),
                keystore_out.as_deref(),
                password_stdin,
            ),
        },
        Command::New {
            target,
            design,
            template,
            plan,
            apply,
            force,
            demo,
        } => scaffold_new(
            cli.json,
            &cli.registry,
            &cli.templates,
            &target,
            &design,
            &template,
            plan,
            apply,
            force,
            demo,
        ),
        Command::Registry { command } => match command {
            RegistryCommand::List {
                network,
                owner,
                kind,
            } => registry_list(cli.json, &cli.registry, network, owner, kind),
            RegistryCommand::Get { id } => registry_get(cli.json, &cli.registry, &id),
            RegistryCommand::Graph { root, depth } => {
                registry_graph(cli.json, &cli.registry, &root, depth)
            }
            RegistryCommand::Drift {
                source_root,
                strict,
            } => registry_drift(cli.json, &cli.registry, &source_root, strict),
            RegistryCommand::Verify { network } => {
                registry_verify(cli.json, &cli.registry, &network).await
            }
            RegistryCommand::Activation { network } => {
                registry_activation(cli.json, &cli.registry, &network)
            }
        },
    }
}

/// Capabilities the launcher probes before handing this binary to the studio.
/// Keep this list in step with the wallet subcommands the host calls.
pub const CLI_FEATURES: [&str; 4] = [
    "wallet-address",
    "wallet-balance-address",
    "wallet-fund-address",
    "wallet-export-keystore",
];

fn version(json: bool) -> ExitCode {
    if json {
        print_json(json!({
            "schema": rhobuilder_core::schema("version"),
            "ok": true,
            "product": rhobuilder_core::PRODUCT,
            "version": rhobuilder_core::VERSION,
            "features": CLI_FEATURES,
        }))
    } else {
        println!("{} {}", rhobuilder_core::PRODUCT, rhobuilder_core::VERSION);
        ExitCode::SUCCESS
    }
}

const DEFAULT_APPS: [&str; 5] = ["r-cash", "r-gen", "r-share", "r-sure", "r-print"];

fn app_list(filter: Option<&str>) -> Vec<String> {
    match filter {
        Some(text) => text
            .split(',')
            .map(str::trim)
            .filter(|item| !item.is_empty())
            .map(str::to_string)
            .collect(),
        None => DEFAULT_APPS.iter().map(|item| item.to_string()).collect(),
    }
}

fn app_list_checked(filter: Option<&str>) -> Result<Vec<String>, String> {
    let apps = app_list(filter);
    if apps.is_empty() {
        return Err(
            "--apps selected no applications; pass a comma-separated list or omit the flag"
                .to_string(),
        );
    }
    Ok(apps)
}

fn install_index(registry: &Path) -> Result<BTreeMap<String, String>, String> {
    let path = registry.join("install").join("index.json");
    let text =
        std::fs::read_to_string(&path).map_err(|error| format!("{}: {error}", path.display()))?;
    let value: Value =
        serde_json::from_str(&text).map_err(|error| format!("{}: {error}", path.display()))?;
    let apps = value
        .get("apps")
        .and_then(Value::as_object)
        .ok_or_else(|| format!("{} has no apps map", path.display()))?;
    let mut index = BTreeMap::new();
    for (app, commit) in apps {
        if let Some(commit) = commit.as_str() {
            index.insert(app.clone(), commit.to_string());
        }
    }
    Ok(index)
}

fn load_install_plan(registry: &Path, app: &str) -> Result<InstallPlan, String> {
    let index = install_index(registry)?;
    let commit = index
        .get(app)
        .ok_or_else(|| format!("no vendored install plan for {app}"))?;
    let path = registry
        .join("install")
        .join(app)
        .join(commit)
        .join("plan.json");
    let text =
        std::fs::read_to_string(&path).map_err(|error| format!("{}: {error}", path.display()))?;
    serde_json::from_str(&text).map_err(|error| format!("{}: {error}", path.display()))
}

fn identity_digest(
    profile: &rhobuilder_chain::NetworkProfile,
    observed: &rhobuilder_chain::NetworkObservation,
) -> String {
    let network_id = observed
        .network_id
        .as_deref()
        .or(profile.network_id.as_deref())
        .unwrap_or("");
    let shard = observed
        .shard_id
        .as_deref()
        .unwrap_or(profile.shard_id.as_str());
    let genesis = observed
        .genesis_block_hash
        .as_deref()
        .or(profile.genesis_block_hash.as_deref())
        .unwrap_or("");
    digest_text(&format!("{network_id}|{shard}|{genesis}"))
}

fn confirm_token(
    profile: &rhobuilder_chain::NetworkProfile,
    observed: &rhobuilder_chain::NetworkObservation,
    plan: Option<&str>,
) -> String {
    let network_id = observed
        .network_id
        .as_deref()
        .or(profile.network_id.as_deref())
        .unwrap_or("");
    let genesis = observed
        .genesis_block_hash
        .as_deref()
        .or(profile.genesis_block_hash.as_deref())
        .unwrap_or("");
    let mut token = format!(
        "network={},networkId={},genesis={}",
        profile.network, network_id, genesis
    );
    if let Some(plan) = plan {
        token.push_str(&format!(",plan={plan}"));
    }
    token
}

fn unix_now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0)
}

/// An approved live campaign: exact identity, a current window, a bounded app set and
/// resolved pins. It does not replace `--allow-live` or the confirmation token; it bounds
/// what those approvals may touch.
fn campaign_gate(
    registry: &Path,
    network: &str,
    profile: &rhobuilder_chain::NetworkProfile,
    observed: Option<&rhobuilder_chain::NetworkObservation>,
    requested_apps: &[String],
    now: u64,
) -> Result<Value, (String, String)> {
    let path = registry.join("campaigns").join(format!("{network}.json"));
    let campaign = read_json_file(&path).map_err(|_| {
        (
            "CampaignMissing".to_string(),
            format!("no approved campaign at {}", path.display()),
        )
    })?;
    if campaign.get("status").and_then(Value::as_str) != Some("approved") {
        return Err((
            "CampaignMissing".to_string(),
            format!("{} is not an approved campaign", path.display()),
        ));
    }
    let expected_network_id = observed
        .and_then(|observed| observed.network_id.as_deref())
        .or(profile.network_id.as_deref())
        .unwrap_or("");
    let expected_shard = observed
        .and_then(|observed| observed.shard_id.as_deref())
        .unwrap_or(profile.shard_id.as_str());
    let expected_genesis = observed
        .and_then(|observed| observed.genesis_block_hash.as_deref())
        .or(profile.genesis_block_hash.as_deref())
        .unwrap_or("");
    let identity_ok = campaign.get("network").and_then(Value::as_str) == Some(network)
        && campaign.get("networkId").and_then(Value::as_str) == Some(expected_network_id)
        && campaign.get("shardId").and_then(Value::as_str) == Some(expected_shard)
        && campaign.get("genesisBlockHash").and_then(Value::as_str) == Some(expected_genesis);
    if !identity_ok {
        return Err((
            "CampaignIdentityMismatch".to_string(),
            "the campaign is bound to a different network, shard or genesis".to_string(),
        ));
    }
    let start = campaign
        .pointer("/window/startUnix")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let end = campaign
        .pointer("/window/endUnix")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    if end <= start || now < start || now >= end {
        return Err((
            "CampaignExpired".to_string(),
            format!("the campaign window [{start}, {end}) does not contain now ({now})"),
        ));
    }
    let apps: Vec<&str> = campaign
        .get("apps")
        .and_then(Value::as_array)
        .map(|items| items.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();
    if apps.is_empty() {
        return Err((
            "CampaignScope".to_string(),
            "the campaign names no apps".to_string(),
        ));
    }
    if let Some(outside) = requested_apps
        .iter()
        .find(|app| !apps.contains(&app.as_str()))
    {
        return Err((
            "CampaignScope".to_string(),
            format!("app {outside} is outside the approved campaign"),
        ));
    }
    let index =
        install_index(registry).map_err(|error| ("CampaignPinMismatch".to_string(), error))?;
    let Some(pins) = campaign.get("pins").and_then(Value::as_object) else {
        return Err((
            "CampaignPinMismatch".to_string(),
            "the campaign carries no pins".to_string(),
        ));
    };
    if pins.is_empty() {
        return Err((
            "CampaignPinMismatch".to_string(),
            "the campaign carries no pins".to_string(),
        ));
    }
    if let Some(app) = requested_apps
        .iter()
        .find(|app| !pins.contains_key(app.as_str()))
    {
        return Err((
            "CampaignPinMismatch".to_string(),
            format!("the campaign carries no pin for requested app {app}"),
        ));
    }
    for (app, pin) in pins {
        let Some(pin) = pin.as_str() else {
            return Err((
                "CampaignPinMismatch".to_string(),
                format!("campaign pin for {app} is not a string"),
            ));
        };
        if pin.starts_with("TBD") || index.get(app).map(String::as_str) != Some(pin) {
            return Err((
                "CampaignPinMismatch".to_string(),
                format!("campaign pin for {app} is {pin}, which does not match the install index"),
            ));
        }
    }
    Ok(campaign)
}

fn campaign_or_fail(
    json: bool,
    registry: &Path,
    network: &str,
    profile: &rhobuilder_chain::NetworkProfile,
    observed: &rhobuilder_chain::NetworkObservation,
    apps: &[String],
) -> Option<ExitCode> {
    match campaign_gate(registry, network, profile, Some(observed), apps, unix_now()) {
        Ok(_) => None,
        Err((kind, message)) => Some(fail(json, &kind, Some("campaign"), &message, 5)),
    }
}

fn is_hex(value: &str, length: usize) -> bool {
    value.len() == length && value.chars().all(|character| character.is_ascii_hexdigit())
}

/// Recompute every mainnet activation prerequisite from files. This never calls a node and
/// never enables a write; it only names what is missing.
fn mainnet_activation_report(registry: &Path) -> Value {
    let activation = read_json_file(&registry.join("networks/mainnet.activation.json"))
        .unwrap_or_else(|_| json!({"schema": "rhobuilder.mainnet-activation/v1"}));
    let profile = read_json_file(&registry.join("networks/mainnet.json")).unwrap_or(Value::Null);
    let release =
        read_json_file(&registry.join("networks/mainnet.release.json")).unwrap_or(Value::Null);
    let install = read_json_file(&registry.join("install/mainnet.json")).unwrap_or(Value::Null);
    let campaign = read_json_file(&registry.join("campaigns/mainnet.json")).unwrap_or(Value::Null);

    let text = |value: &Value, pointer: &str| -> String {
        value
            .pointer(pointer)
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string()
    };
    let profile_identity = json!({
        "networkId": text(&profile, "/networkId"),
        "shardId": text(&profile, "/shardId"),
        "genesisBlockHash": text(&profile, "/genesisBlockHash"),
        "endpoint": text(&profile, "/endpoint"),
    });
    let profile_ok = !profile_identity["endpoint"]
        .as_str()
        .unwrap_or("")
        .is_empty()
        && !profile_identity["networkId"]
            .as_str()
            .unwrap_or("")
            .is_empty()
        && is_hex(
            profile_identity["genesisBlockHash"].as_str().unwrap_or(""),
            64,
        );
    let identity_ok = profile_ok
        && text(&profile, "/observed/networkId") == text(&profile, "/networkId")
        && text(&profile, "/observed/genesisBlockHash") == text(&profile, "/genesisBlockHash");
    let release_ok = release.get("schema").and_then(Value::as_str)
        == Some("rholo.client-release/v1")
        && is_hex(text(&release, "/sourceSha").as_str(), 40)
        && is_hex(text(&release, "/binarySha256").as_str(), 64)
        && text(&release, "/networkId") == text(&profile, "/networkId")
        && text(&release, "/genesisBlockHash") == text(&profile, "/genesisBlockHash");
    let sdk_ok = text(&activation, "/signing/scheme") == rhobuilder_chain::SIGNING_SCHEME
        && text(&activation, "/signing/sdkRev") == rhobuilder_chain::REQUIRED_RCASH_SDK_REV
        && text(&release, "/signing/scheme") == rhobuilder_chain::SIGNING_SCHEME
        && text(&release, "/signing/sdkRev") == rhobuilder_chain::REQUIRED_RCASH_SDK_REV;
    let admission_ok = text(&release, "/httpAdmission/status") == "live"
        && text(&release, "/httpAdmission/evidence").starts_with("https://");
    let genesis = text(&profile, "/genesisBlockHash");
    let roots_ok = ["r-cash", "r-gen", "r-sure", "r-share", "r-print"]
        .iter()
        .all(|app| {
            let entry = &install["apps"][app];
            entry.get("verified").and_then(Value::as_bool) == Some(true)
                && text(entry, "/evidence/genesisBlockHash") == genesis
                && entry
                    .pointer("/evidence/finalized")
                    .and_then(Value::as_bool)
                    == Some(true)
                && !text(entry, "/evidence/deployId").is_empty()
        });
    let typed_profile =
        rhobuilder_chain::load_profile(&registry.join("networks/mainnet.json")).ok();
    let campaign_ok = match &typed_profile {
        Some(typed_profile) => {
            campaign_gate(registry, "mainnet", typed_profile, None, &[], unix_now()).is_ok()
        }
        None => false,
    };
    let approval_ok = campaign_ok
        && !text(&campaign, "/approvedBy").is_empty()
        && !text(&campaign, "/approvalReference").is_empty()
        && !text(&campaign, "/approvedAt").is_empty();

    let states = [
        (
            "network-profile",
            profile_ok,
            "the mainnet profile is incomplete",
        ),
        (
            "identity-qualified",
            identity_ok,
            "no matching read-only identity record is committed",
        ),
        (
            "client-release",
            release_ok,
            "networks/mainnet.release.json is missing or does not match the profile",
        ),
        (
            "signing-sdk",
            sdk_ok,
            "the D-1 SDK revision is not recorded consistently",
        ),
        (
            "http-admission",
            admission_ok,
            "no live mainnet HTTP admission evidence is recorded",
        ),
        (
            "verified-roots",
            roots_ok,
            "the five application roots lack finalized mainnet evidence",
        ),
        (
            "approved-campaign",
            campaign_ok,
            "no current approved mainnet campaign exists",
        ),
        (
            "operator-activation",
            approval_ok,
            "the operator approval fields are not recorded",
        ),
    ];
    let mut unmet = Vec::new();
    let required = activation
        .get("required")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    for (id, met, fallback) in states {
        if met {
            continue;
        }
        let declared = required
            .iter()
            .find(|entry| entry.get("id").and_then(Value::as_str) == Some(id));
        unmet.push(json!({
            "id": id,
            "state": "unmet",
            "detail": declared
                .and_then(|entry| entry.get("detail"))
                .and_then(Value::as_str)
                .unwrap_or(fallback),
            "next": declared
                .and_then(|entry| entry.get("next"))
                .and_then(Value::as_str)
                .unwrap_or("Record the prerequisite with evidence, then re-run this check."),
        }));
    }
    let ready = unmet.is_empty();
    let refused = profile.get("deploy").and_then(Value::as_str) == Some("refused");
    let premature = !refused && !ready;
    json!({
        "schema": "rhobuilder.mainnet-activation/v1",
        "ok": ready && !refused && !premature,
        "network": "mainnet",
        "ready": ready,
        "readyToActivate": ready && refused,
        "refused": refused,
        "prematureActivation": premature,
        "identity": profile_identity,
        "unmet": unmet,
        "note": "This report never contacts a node. A ready checklist still needs a separate reviewed profile change.",
    })
}

fn registry_activation(json: bool, registry: &Path, network: &str) -> ExitCode {
    if network != "mainnet" {
        return fail(
            json,
            "Usage",
            Some("network"),
            "registry activation is for mainnet",
            2,
        );
    }
    let report = mainnet_activation_report(registry);
    if json {
        print_json(report.clone());
    } else {
        println!(
            "mainnet activation: {}",
            if report["ready"].as_bool() == Some(true) {
                "ready for a reviewed profile change"
            } else {
                "refused"
            }
        );
        for item in report["unmet"].as_array().into_iter().flatten() {
            println!(
                "  unmet {}: {}",
                item["id"].as_str().unwrap_or("?"),
                item["detail"].as_str().unwrap_or("")
            );
        }
    }
    if !json && report["prematureActivation"].as_bool() == Some(true) {
        println!("  error: mainnet.deploy is not refused while prerequisites are unmet");
    }
    if report["ok"].as_bool() == Some(true) {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(1)
    }
}

fn mainnet_refusal(registry: &Path) -> Option<(String, String)> {
    let report = mainnet_activation_report(registry);
    if report["ready"].as_bool() == Some(true) {
        return None;
    }
    let names: Vec<String> = report["unmet"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|item| item["id"].as_str().map(str::to_string))
        .collect();
    Some((
        "MainnetRefused".to_string(),
        format!(
            "mainnet is refused; unmet activation prerequisites: {}. Run `rhobuilder registry activation --network mainnet`.",
            names.join(", ")
        ),
    ))
}

fn checked_keys_path(path: &Path, network: &str) -> Result<PathBuf, String> {
    if network == "devnet" {
        return Ok(path.to_path_buf());
    }
    let cwd = std::env::current_dir().map_err(|error| error.to_string())?;
    keystore::require_under(path, &cwd).map_err(|error| error.to_string())
}

/// Legacy signing is an explicit opt-in for a pre-D-1 local node only. A live network must
/// sign the D-1 genesis-bound preimage, so the flag is refused before any key is loaded.
fn legacy_refusal(json: bool, network: &str, legacy: bool) -> Option<ExitCode> {
    if !legacy || network == "devnet" {
        return None;
    }
    Some(fail(
        json,
        "LegacySigningRefused",
        Some("legacy-signing"),
        &format!(
            "--legacy-signing is only for devnet; {network} must sign the D-1 genesis-bound preimage"
        ),
        5,
    ))
}

/// A short, stable cache segment for the trusted genesis. A reset or a different network
/// must never reuse signed bytes from another chain.
fn genesis_tag(profile: &rhobuilder_chain::NetworkProfile) -> String {
    profile
        .genesis_block_hash
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| value.chars().take(12).collect())
        .unwrap_or_else(|| "unpinned".to_string())
}

fn default_op_cache(
    network: &str,
    profile: &rhobuilder_chain::NetworkProfile,
    suffix: Option<&str>,
) -> PathBuf {
    let mut path = PathBuf::from(".ops")
        .join("ops")
        .join(network)
        .join(genesis_tag(profile));
    if let Some(suffix) = suffix {
        path = path.join(suffix);
    }
    path
}

fn digest_text(text: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(text.as_bytes());
    rhobuilder_core::hex(&hasher.finalize())
}

fn digest_json(value: &Value) -> String {
    match serde_json::to_vec(value) {
        Ok(bytes) => digest_text(&String::from_utf8_lossy(&bytes)),
        Err(_) => digest_text("encoding-error"),
    }
}

fn profile_error(json: bool, path: &Path, error: &str) -> ExitCode {
    fail(
        json,
        "ProfileError",
        None,
        &format!("{}: {error}", path.display()),
        2,
    )
}

fn probe_error(json: bool, error: rhobuilder_chain::ProbeError) -> ExitCode {
    let (kind, code) = match &error {
        rhobuilder_chain::ProbeError::Gated { .. } => ("NetworkGated", 2),
        rhobuilder_chain::ProbeError::NoEndpoint { .. } => ("NoEndpoint", 2),
        rhobuilder_chain::ProbeError::Http(_) => ("NodeUnavailable", 4),
        rhobuilder_chain::ProbeError::BadResponse { .. } => ("BadResponse", 4),
        rhobuilder_chain::ProbeError::IdentityMismatch { .. } => ("IdentityMismatch", 2),
        rhobuilder_chain::ProbeError::SigningIdentity(_) => ("SigningIdentity", 5),
        rhobuilder_chain::ProbeError::Io(_) | rhobuilder_chain::ProbeError::Json(_) => {
            ("ProfileError", 2)
        }
    };
    fail(json, kind, None, &error.to_string(), code)
}

async fn probe_checked(
    json: bool,
    registry_path: &Path,
    network: &str,
) -> Result<
    (
        rhobuilder_chain::NetworkProfile,
        rhobuilder_chain::NetworkObservation,
        Vec<rhobuilder_chain::Check>,
    ),
    ExitCode,
> {
    if network == "mainnet" {
        if let Some((kind, message)) = mainnet_refusal(registry_path) {
            return Err(fail(json, &kind, Some("activation"), &message, 2));
        }
    }
    let profile_path = registry_path
        .join("networks")
        .join(format!("{network}.json"));
    let profile = rhobuilder_chain::load_profile(&profile_path)
        .map_err(|error| profile_error(json, &profile_path, &error.to_string()))?;
    let observed = rhobuilder_chain::probe(&profile)
        .await
        .map_err(|error| probe_error(json, error))?;
    let checks = rhobuilder_chain::compare(&profile, &observed);
    if let Some(failure) = rhobuilder_chain::first_failure(&checks) {
        let (status, hint) = error_copy("IdentityMismatch");
        let mut error = json!({
            "type": "IdentityMismatch",
            "field": failure.name,
            "message": failure.detail,
            "status": status,
        });
        if let Some(hint) = hint {
            error["hint"] = Value::String(hint.to_string());
        }
        let envelope = json!({
            "schema": rhobuilder_core::schema("identity"),
            "ok": false,
            "kind": "error",
            "network": network,
            "observed": observed,
            "checks": checks,
            "error": error,
        });
        if json {
            if let Err(error) = emit_json(&envelope) {
                eprintln!("rhobuilder: cannot encode JSON: {error}");
            }
        } else {
            eprintln!(
                "baseline {network}: identity mismatch at {}: {}",
                failure.name, failure.detail
            );
            if let Some(hint) = hint {
                eprintln!("  next: {hint}");
            }
        }
        return Err(ExitCode::from(2));
    }
    Ok((profile, observed, checks))
}

fn read_json_file(path: &Path) -> Result<Value, String> {
    let text =
        std::fs::read_to_string(path).map_err(|error| format!("{}: {error}", path.display()))?;
    serde_json::from_str(&text).map_err(|error| format!("{}: {error}", path.display()))
}

async fn baseline_preflight(
    json: bool,
    registry_path: &Path,
    network: &str,
    strict: bool,
    project: Option<&Path>,
    probe: bool,
) -> ExitCode {
    if network != "testnet" {
        return fail(
            json,
            "Usage",
            Some("network"),
            "baseline preflight is for testnet; live execution is gated",
            2,
        );
    }
    let profile_path = registry_path.join("networks").join("testnet.json");
    let profile = match read_json_file(&profile_path) {
        Ok(value) => value,
        Err(error) => return fail(json, "RegistryError", None, &error, 2),
    };
    let typed_profile = match rhobuilder_chain::load_profile(&profile_path) {
        Ok(profile) => profile,
        Err(error) => return fail(json, "ProfileError", None, &error.to_string(), 2),
    };
    let mut identity_observed = None;
    let mut identity_checks: Vec<rhobuilder_chain::Check> = Vec::new();
    if probe {
        match probe_checked(json, registry_path, network).await {
            Ok((_, observed, checks)) => {
                identity_observed = Some(observed);
                identity_checks = checks;
            }
            Err(code) => return code,
        }
    }
    let observed_genesis = identity_observed
        .as_ref()
        .and_then(|observed| observed.genesis_block_hash.as_deref())
        .or(typed_profile.genesis_block_hash.as_deref());
    let release = read_json_file(&registry_path.join("networks").join("testnet.release.json"))
        .unwrap_or(Value::Null);
    let primitives = match read_json_file(&registry_path.join("primitives.json")) {
        Ok(value) => value,
        Err(error) => return fail(json, "RegistryError", None, &error, 2),
    };
    let install = read_json_file(&registry_path.join("install").join("index.json"))
        .unwrap_or_else(|_| json!({"apps": {}}));

    let mut pins = Vec::new();
    if let Some(map) = primitives.get("pins").and_then(Value::as_object) {
        for (app, pin) in map {
            let (text, state) = if let Some(text) = pin.as_str() {
                (
                    text.to_string(),
                    if text.starts_with("TBD") {
                        "tbd"
                    } else {
                        "pinned"
                    },
                )
            } else {
                (pin.to_string(), "pinned")
            };
            pins.push(json!({"app": app, "pin": text, "state": state}));
            if let Some(consumers) = pin.as_object() {
                for (consumer, pin) in consumers {
                    let text = pin.as_str().unwrap_or("?").to_string();
                    pins.push(json!({
                        "app": format!("{app}/{consumer}"),
                        "pin": text,
                        "state": if text.starts_with("TBD") { "tbd" } else { "pinned" },
                    }));
                }
            }
        }
    }

    let mut roots = Vec::new();
    if let Some(map) = profile.get("roots").and_then(Value::as_object) {
        for (app, root) in map {
            roots.push(json!({
                "app": app,
                "status": root.get("status").and_then(Value::as_str).unwrap_or("unknown"),
                "verified": root.get("verified").and_then(Value::as_bool).unwrap_or(false),
                "root": root.get("root").and_then(Value::as_str),
                "committedManifest": root.get("committedManifest").and_then(Value::as_str),
                "uncommittedCandidate": root.get("uncommittedCandidate").and_then(Value::as_str),
                "accountFactoryCandidate": root.get("accountFactoryCandidate").and_then(Value::as_str),
            }));
        }
    }

    let mut blockers = Vec::new();
    for check in &identity_checks {
        if check.status == "fail" {
            blockers.push(json!({
                "kind": "identity-mismatch",
                "detail": format!("{}: {}", check.name, check.detail),
                "hint": "Re-probe the current node and update the pinned identity only with evidence.",
            }));
        }
    }
    let resolution = network_roots_report(registry_path, network, observed_genesis);
    for conflict in &resolution.conflicts {
        blockers.push(json!({
            "kind": "root-conflict",
            "detail": conflict,
            "hint": "Reconcile the client release and the install manifest; never choose a root silently.",
        }));
    }
    for previous in &resolution.previous_genesis {
        blockers.push(json!({
            "kind": "previous-genesis",
            "detail": previous,
            "hint": "Re-verify the root against the current genesis; stale roots are not dependencies.",
        }));
    }
    for app in ["r-cash", "r-gen", "r-sure", "r-share", "r-print"] {
        if !resolution.roots.contains_key(app) {
            blockers.push(json!({
                "kind": "missing-root",
                "detail": format!("{app} has no verified root for the current genesis"),
                "hint": "Verify the root at a finalized block and record the evidence before any live deploy.",
            }));
        }
    }
    for pin in &pins {
        if pin.get("state").and_then(Value::as_str) == Some("tbd") {
            blockers.push(json!({
                "kind": "tbd-pin",
                "detail": format!("{} pin is {}", pin["app"], pin["pin"]),
                "hint": "Resolve the maintainer pin or record an explicit approval before live use.",
            }));
        }
    }
    let install_sure = install
        .get("apps")
        .and_then(|apps| apps.get("r-sure"))
        .and_then(Value::as_str);
    let consumer_sure = primitives
        .get("pins")
        .and_then(|pins| pins.get("r-gen"))
        .and_then(|pins| pins.get("r-sure"))
        .and_then(Value::as_str);
    if let (Some(install_sure), Some(consumer_sure)) = (install_sure, consumer_sure) {
        if install_sure != consumer_sure {
            blockers.push(json!({
                "kind": "pin-mismatch",
                "detail": format!("r-sure install pin {install_sure} but r-gen names {consumer_sure}"),
                "hint": "Prove the adapter on devnet before a live campaign; never deploy two r-gen roots.",
            }));
        }
    }
    let faucet_amount = profile
        .get("faucet")
        .and_then(|faucet| faucet.get("amount"))
        .and_then(Value::as_i64)
        .unwrap_or(0);
    if faucet_amount <= 0 {
        blockers.push(json!({
            "kind": "funding",
            "detail": "no testnet faucet amount is recorded",
            "hint": "Record the faucet arithmetic and get explicit approval for any spend.",
        }));
    }

    let sdk_rev = release
        .pointer("/signing/sdkRev")
        .and_then(Value::as_str)
        .unwrap_or("");
    if sdk_rev != rhobuilder_chain::REQUIRED_RCASH_SDK_REV {
        blockers.push(json!({
            "kind": "sdk-rev",
            "detail": format!(
                "testnet.release.json signs with {sdk_rev}, expected {}",
                rhobuilder_chain::REQUIRED_RCASH_SDK_REV
            ),
            "hint": "Adopt the reviewed D-1 SDK revision and record it in the client release before signing.",
        }));
    }
    let scheme = release
        .pointer("/signing/scheme")
        .and_then(Value::as_str)
        .unwrap_or("");
    if scheme != rhobuilder_chain::SIGNING_SCHEME {
        blockers.push(json!({
            "kind": "signing-scheme",
            "detail": format!("client release names signing scheme {scheme:?}"),
            "hint": "A live network must sign the D-1 genesis-bound preimage (domainV1).",
        }));
    }
    let admission = release
        .pointer("/httpAdmission/status")
        .and_then(Value::as_str)
        .unwrap_or("missing");
    if admission != "live" {
        blockers.push(json!({
            "kind": "http-admission",
            "detail": format!("testnet HTTP admission is {admission}"),
            "hint": "The public endpoint must pass the relayed genesis-bound deploy rollout before live signing; see rholo#729.",
        }));
    }
    match campaign_gate(
        registry_path,
        network,
        &typed_profile,
        identity_observed.as_ref(),
        &[],
        unix_now(),
    ) {
        Ok(_) => {}
        Err((kind, message)) => blockers.push(json!({
            "kind": "campaign",
            "detail": format!("{kind}: {message}"),
            "hint": "Commit an approved registry/campaigns/testnet.json for this window and identity.",
        })),
    }
    let stage = project.map(stage_gate);
    if let Some(stage) = &stage {
        if stage.get("ok").and_then(Value::as_bool) != Some(true) {
            blockers.push(json!({
                "kind": "stage",
                "detail": "the project has no current MVP or release stage record",
                "hint": "Run `rhobuilder stage check --stage mvp --record` after the evidence it binds to.",
            }));
        }
    }
    let funding = json!({
        "faucetAmount": faucet_amount,
        "oneDripPerAddress": true,
        "dripsRequired": 1,
        "note": "The faucet is one 0.3 REV drip per address and is rate-limited; consolidation needs separate approval. Verify phlo arithmetic before execution.",
    });
    let ok = blockers.is_empty();
    let envelope = json!({
        "schema": rhobuilder_core::schema("baseline-preflight"),
        "ok": ok,
        "network": network,
        "pins": pins,
        "roots": roots,
        "funding": funding,
        "blockers": blockers,
        "resolvedRoots": resolution.roots,
        "previousGenesis": resolution.previous_genesis,
        "stage": stage,
        "execution": {
            "live": false,
            "requiresAllowLive": true,
            "requiresConfirm": true,
            "signingScheme": release.pointer("/signing/scheme"),
            "sdkRev": release.pointer("/signing/sdkRev"),
            "httpAdmission": release.pointer("/httpAdmission/status"),
            "networkId": profile.get("networkId"),
            "genesisBlockHash": profile.get("genesisBlockHash"),
        },
        "evidenceTemplate": "docs/src/evidence/testnet-campaign.template.json",
    });
    if json {
        if let Err(error) = emit_json(&envelope) {
            eprintln!("rhobuilder: cannot encode JSON: {error}");
            return ExitCode::from(1);
        }
    } else {
        println!(
            "testnet preflight: {} blocker(s)",
            envelope["blockers"].as_array().map_or(0, Vec::len)
        );
        for blocker in envelope["blockers"].as_array().into_iter().flatten() {
            println!(
                "  {}: {}",
                blocker["kind"].as_str().unwrap_or("?"),
                blocker["detail"].as_str().unwrap_or("")
            );
            if let Some(hint) = blocker["hint"].as_str() {
                println!("    next: {hint}");
            }
        }
    }
    // A blocked preflight is a refusal, whether or not --strict was passed; automation that
    // only reads the exit code must not see success while blockers remain.
    let _ = strict;
    if !ok {
        ExitCode::from(1)
    } else {
        ExitCode::SUCCESS
    }
}

async fn baseline_plan(
    json: bool,
    registry_path: &Path,
    network: &str,
    apps_filter: Option<&str>,
) -> ExitCode {
    let (profile, observed, checks) = match probe_checked(json, registry_path, network).await {
        Ok(value) => value,
        Err(code) => return code,
    };
    let apps = match app_list_checked(apps_filter) {
        Ok(apps) => apps,
        Err(error) => return fail(json, "Usage", Some("apps"), &error, 2),
    };
    let mut step_plan = Vec::new();
    for app in &apps {
        let plan = match load_install_plan(registry_path, app) {
            Ok(plan) => plan,
            Err(error) => return fail(json, "InstallPlanError", Some("app"), &error, 2),
        };
        let preview = match executor::preview(&plan, registry_path, &executor::dummy_values()) {
            Ok(preview) => preview,
            Err(error) => return executor_error(json, error),
        };
        step_plan.push(json!({
            "app": app,
            "commit": plan.commit,
            "rootKey": plan.root_key,
            "dependencies": plan.dependencies,
            "steps": preview.steps.len(),
            "preview": preview,
        }));
    }
    let plan_digest = digest_json(&json!(step_plan));
    let token = confirm_token(&profile, &observed, Some(&plan_digest));
    let envelope = json!({
        "schema": rhobuilder_core::schema("baseline-plan"),
        "ok": true,
        "network": network,
        "identity": {"observed": observed, "checks": checks},
        "identityDigest": identity_digest(&profile, &observed),
        "planDigest": plan_digest,
        "confirmation": token,
        "apps": step_plan,
        "execution": if network == "devnet" { "local" } else { "gated" },
        "prerequisites": [
            "for testnet: explicit campaign approval and a funded key",
            "for testnet: --allow-live and the confirmation token with the plan digest",
            "root verification is a signed read; 429 is not_run",
            "vendored pinned terms; no sibling repo is modified",
        ],
        "note": "plan is read-only; execute is a separate gated command",
    });
    if json {
        return print_json(envelope);
    }
    println!(
        "baseline plan {network}: {}",
        if network == "devnet" {
            "local"
        } else {
            "gated"
        }
    );
    for app in &apps {
        println!("  {app}");
    }
    println!("  planDigest: {plan_digest}");
    if let Some(token) = envelope.get("confirmation").and_then(Value::as_str) {
        println!("  confirmation: {token}");
    }
    ExitCode::SUCCESS
}

fn baseline_keygen(json: bool, network: &str, out: Option<&Path>, force: bool) -> ExitCode {
    let cwd = match std::env::current_dir() {
        Ok(cwd) => cwd,
        Err(error) => return fail(json, "Io", None, &error.to_string(), 2),
    };
    let path = out
        .map(Path::to_path_buf)
        .unwrap_or_else(|| PathBuf::from(".ops").join(network).join("keys.json"));
    let path = match keystore::require_under(&path, &cwd) {
        Ok(path) => path,
        Err(error) => return fail(json, "UnsafeKeyPath", Some("out"), &error.to_string(), 6),
    };
    let keys = match keystore::generate(&path, keystore::DEFAULT_ROLES, force) {
        Ok(keys) => keys,
        Err(error) => return fail(json, "Keystore", None, &error.to_string(), 6),
    };
    let report = keystore::public_report(&keys);
    if json {
        return print_json(json!({
            "schema": rhobuilder_core::schema("baseline-keygen"),
            "ok": true,
            "network": network,
            "path": path.display().to_string(),
            "keys": report["keys"],
        }));
    }
    println!(
        "baseline keygen {network}: {} keys at {}",
        report["count"],
        path.display()
    );
    for key in report["keys"].as_array().into_iter().flatten() {
        println!(
            "  {:10} {}",
            key["name"].as_str().unwrap_or("?"),
            key["address"].as_str().unwrap_or("?")
        );
    }
    ExitCode::SUCCESS
}

#[allow(clippy::too_many_arguments)]
async fn baseline_fund(
    json: bool,
    registry_path: &Path,
    network: &str,
    keys_path: &Path,
    plan_only: bool,
    execute: bool,
    allow_live: bool,
    confirm: Option<&str>,
) -> ExitCode {
    if plan_only && execute {
        return fail(
            json,
            "Usage",
            None,
            "--plan and --execute are mutually exclusive",
            2,
        );
    }
    let (profile, observed, _) = match probe_checked(json, registry_path, network).await {
        Ok(value) => value,
        Err(code) => return code,
    };
    let keys_path = match checked_keys_path(keys_path, network) {
        Ok(path) => path,
        Err(error) => return fail(json, "UnsafeKeyPath", Some("keys"), &error, 6),
    };
    if network != "devnet" {
        if let Err(error) = keystore::assert_safe_for(&keys_path, network) {
            return fail(json, "UnsafeKey", Some("keys"), &error.to_string(), 6);
        }
    }
    let keys = match keystore::load(&keys_path) {
        Ok(keys) => keys,
        Err(error) => return fail(json, "Keystore", Some("keys"), &error.to_string(), 6),
    };
    let Some(deployer) = keys.keys.get("deployer") else {
        return fail(
            json,
            "MissingKey",
            Some("keys"),
            "keys file has no deployer",
            6,
        );
    };
    if network == "devnet" {
        let amount = funding::devnet_amount(10);
        let plan = json!({
            "schema": "rhobuilder.fund-plan/v1",
            "network": network,
            "address": deployer.address,
            "amount": amount,
            "source": "in-container validator",
            "execute": execute,
        });
        if !execute {
            if json {
                return print_json(plan);
            }
            println!(
                "baseline fund {network}: {} drops to {} (pass --execute to transfer)",
                amount, deployer.address
            );
            return ExitCode::SUCCESS;
        }
        let node_url = profile.endpoint.clone().unwrap_or_default();
        let container =
            std::env::var("RHOBUILDER_CONTAINER").unwrap_or_else(|_| "devnet-bootstrap".into());
        let key_path = std::env::var("RHOBUILDER_KEY_PATH")
            .unwrap_or_else(|_| "/var/lib/rnode/validator.hex".into());
        let request = funding::DevnetFundRequest {
            node_url: &node_url,
            container: &container,
            shard: &profile.shard_id,
            key_path: &key_path,
            target_public: &deployer.public,
            target_address: &deployer.address,
            amount,
            timeout: std::time::Duration::from_secs(180),
        };
        return match funding::fund_devnet(request).await {
            Ok(report) => {
                if json {
                    print_json(json!({
                        "schema": rhobuilder_core::schema("baseline-fund"),
                        "ok": true,
                        "network": network,
                        "deployId": report.deploy_id,
                        "blockHash": report.block_hash,
                        "status": report.status,
                        "amount": report.amount,
                        "address": report.address,
                    }))
                } else {
                    println!(
                        "baseline fund {network}: {} drops to {} ({})",
                        report.amount, report.address, report.status
                    );
                    ExitCode::SUCCESS
                }
            }
            Err(error) => funding_error(json, error),
        };
    }
    let drip = profile
        .faucet
        .as_ref()
        .and_then(|faucet| faucet.amount)
        .unwrap_or(30_000_000);
    let faucet_plan = funding::faucet_plan(&deployer.address, drip);
    if !execute {
        if json {
            return print_json(faucet_plan);
        }
        println!(
            "baseline fund {network}: one dripped {} drops to {} (--execute requires live approval)",
            drip, deployer.address
        );
        return ExitCode::SUCCESS;
    }
    let expected = confirm_token(&profile, &observed, None);
    if !allow_live {
        return fail(
            json,
            "LiveExecutionGated",
            None,
            "testnet funding needs --allow-live",
            5,
        );
    }
    if confirm != Some(expected.as_str()) {
        return fail(
            json,
            "ConfirmationMismatch",
            Some("confirm"),
            &format!("pass --confirm '{expected}'"),
            5,
        );
    }
    if let Some(code) = campaign_or_fail(json, registry_path, network, &profile, &observed, &[]) {
        return code;
    }
    let node_url = profile.endpoint.clone().unwrap_or_default();
    let faucet_path = profile
        .faucet
        .as_ref()
        .and_then(|faucet| faucet.path.as_deref())
        .unwrap_or("/api/faucet");
    match funding::faucet_drip(&node_url, faucet_path, &deployer.address).await {
        Ok(value) => print_json(json!({
            "schema": rhobuilder_core::schema("baseline-fund"),
            "ok": true,
            "network": network,
            "faucet": value,
        })),
        Err(error) => fail(json, "FundingError", None, &error.to_string(), 4),
    }
}

async fn seed_testnet_candidates(
    registry_path: &Path,
    profile: &rhobuilder_chain::NetworkProfile,
    keys: &DevnetKeys,
    plan: &InstallPlan,
    state_path: &Path,
    op_cache: &Path,
    legacy_signing: bool,
) -> Result<Option<String>, String> {
    if state_path.is_file() {
        return Ok(None);
    }
    let profile_path = registry_path.join("networks").join("testnet.json");
    let value: Value = std::fs::read_to_string(&profile_path)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .ok_or_else(|| format!("{} is not JSON", profile_path.display()))?;
    let roots = value
        .get("roots")
        .and_then(|roots| roots.get("r-cash"))
        .cloned()
        .unwrap_or(Value::Null);
    let mut candidates = Vec::new();
    for key in ["committedManifest", "uncommittedCandidate", "root"] {
        if let Some(root) = roots.get(key).and_then(Value::as_str) {
            if !candidates.iter().any(|item| item == root) {
                candidates.push(root.to_string());
            }
        }
    }
    if candidates.is_empty() {
        return Ok(None);
    }
    let key = keys.key("deployer").map_err(|error| error.to_string())?;
    let client = rhobuilder_chain::signing_client(profile, key, 2_000_000, 1, legacy_signing)
        .map_err(|error| error.to_string())?;
    let mut partial: Option<String> = None;
    for root in candidates {
        let found = rhobuilder_chain::root::verify_keys(
            &client,
            &root,
            &plan.required_keys,
            plan.resolve_arity,
            &op_cache.join("verify"),
        )
        .await
        .map_err(|error| error.to_string())?;
        if plan.required_keys.iter().all(|key| found.contains_key(key)) {
            let state = json!({
                "schema": "rhobuilder.install-state/v1",
                "network": "testnet",
                "app": "r-cash",
                "commit": plan.commit,
                "rootUri": root,
                "captured": {},
                "steps": {},
                "status": "verified",
            });
            if let Some(parent) = state_path.parent() {
                std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
            }
            std::fs::write(
                state_path,
                serde_json::to_string_pretty(&state).map_err(|error| error.to_string())? + "\n",
            )
            .map_err(|error| error.to_string())?;
            return Ok(Some(root));
        }
        if !found.is_empty() && partial.is_none() {
            partial = Some(root);
        }
    }
    if let Some(root) = partial {
        return Err(format!(
            "candidate {root} is partial; required r-cash keys are missing. \
             Pass an explicit partial-root override or approve a full r-cash deploy."
        ));
    }
    Ok(None)
}

#[allow(clippy::too_many_arguments)]
async fn baseline_run(
    json: bool,
    registry_path: &Path,
    network: &str,
    keys_path: Option<&Path>,
    dry_run: bool,
    execute: bool,
    legacy_signing: bool,
    allow_live: bool,
    confirm: Option<&str>,
    apps_filter: Option<&str>,
    op_cache: Option<&Path>,
    min_lock_blocks: i64,
) -> ExitCode {
    if dry_run == execute {
        return fail(
            json,
            "Usage",
            None,
            "baseline run needs exactly one of --dry-run or --execute",
            2,
        );
    }
    let (profile, observed, checks) = match probe_checked(json, registry_path, network).await {
        Ok(value) => value,
        Err(code) => return code,
    };
    if let Some(code) = legacy_refusal(json, network, legacy_signing) {
        return code;
    }
    let apps = match app_list_checked(apps_filter) {
        Ok(apps) => apps,
        Err(error) => return fail(json, "Usage", Some("apps"), &error, 2),
    };
    let mut previews = Vec::new();
    for app in &apps {
        let plan = match load_install_plan(registry_path, app) {
            Ok(plan) => plan,
            Err(error) => return fail(json, "InstallPlanError", Some("app"), &error, 2),
        };
        let preview = match executor::preview(&plan, registry_path, &executor::dummy_values()) {
            Ok(preview) => preview,
            Err(error) => return executor_error(json, error),
        };
        previews.push(json!({"app": app, "preview": preview}));
    }
    let plan_digest = digest_json(&json!(previews));
    if dry_run {
        let envelope = json!({
            "schema": rhobuilder_core::schema("baseline-execute"),
            "ok": true,
            "network": network,
            "status": "planned",
            "dryRun": true,
            "identity": {"observed": observed, "checks": checks},
            "identityDigest": identity_digest(&profile, &observed),
            "planDigest": plan_digest,
            "confirmation": confirm_token(&profile, &observed, Some(&plan_digest)),
            "apps": previews,
            "note": "dry-run: no key loaded, no signed bytes, no POST",
        });
        if json {
            return print_json(envelope);
        }
        println!("baseline run {network}: planned (no writes)");
        println!("  planDigest: {plan_digest}");
        if let Some(token) = envelope.get("confirmation").and_then(Value::as_str) {
            println!("  confirmation: {token}");
        }
        return ExitCode::SUCCESS;
    }
    let Some(keys_path) = keys_path else {
        return fail(
            json,
            "MissingKey",
            Some("keys"),
            "baseline run needs --keys",
            6,
        );
    };
    let keys_path = match checked_keys_path(keys_path, network) {
        Ok(path) => path,
        Err(error) => return fail(json, "UnsafeKeyPath", Some("keys"), &error, 6),
    };
    if let Err(error) = keystore::assert_safe_for(&keys_path, network) {
        return fail(json, "UnsafeKey", Some("keys"), &error.to_string(), 6);
    }
    if network != "devnet" {
        if !allow_live {
            return fail(
                json,
                "LiveExecutionGated",
                None,
                "testnet baseline needs --allow-live",
                5,
            );
        }
        let expected = confirm_token(&profile, &observed, Some(&plan_digest));
        if confirm != Some(expected.as_str()) {
            return fail(
                json,
                "ConfirmationMismatch",
                Some("confirm"),
                &format!("pass --confirm '{expected}'"),
                5,
            );
        }
        if let Some(code) =
            campaign_or_fail(json, registry_path, network, &profile, &observed, &apps)
        {
            return code;
        }
    }
    let keys = match keystore::load(&keys_path) {
        Ok(keys) => keys,
        Err(error) => return fail(json, "Keystore", Some("keys"), &error.to_string(), 6),
    };
    let node_url = profile.endpoint.clone().unwrap_or_default();
    let op_cache = op_cache
        .map(Path::to_path_buf)
        .unwrap_or_else(|| default_op_cache(network, &profile, None));
    if network == "testnet" {
        let rplan = match load_install_plan(registry_path, "r-cash") {
            Ok(plan) => plan,
            Err(error) => return fail(json, "InstallPlanError", Some("app"), &error, 2),
        };
        let state_path = PathBuf::from(".ops")
            .join("state")
            .join("testnet-r-cash.json");
        match seed_testnet_candidates(
            registry_path,
            &profile,
            &keys,
            &rplan,
            &state_path,
            &op_cache,
            legacy_signing,
        )
        .await
        {
            Ok(Some(root)) => {
                if !json {
                    println!("baseline run testnet: adopting r-cash candidate {root}");
                }
            }
            Ok(None) => {}
            Err(error) => return fail(json, "PartialRoot", None, &error, 1),
        }
    }
    let mut roots: BTreeMap<String, String> = BTreeMap::new();
    let mut reports = Vec::new();
    for app in &apps {
        let plan = match load_install_plan(registry_path, app) {
            Ok(plan) => plan,
            Err(error) => return fail(json, "InstallPlanError", Some("app"), &error, 2),
        };
        let state_path = PathBuf::from(".ops")
            .join("state")
            .join(format!("{network}-{app}.json"));
        let config = ExecutorConfig {
            network,
            network_id: observed.network_id.as_deref(),
            genesis_block_hash: observed.genesis_block_hash.as_deref(),
            legacy_signing,
            node_url: &node_url,
            shard: &profile.shard_id,
            registry_root: registry_path,
            terms_dir: None,
            key_name: "deployer",
            admin_names: ["admin1", "admin2", "admin3"],
            issuer_name: "issuer",
            reporter_names: ["reporter1", "reporter2", "reporter3"],
            roots: &roots,
            state_path: &state_path,
            op_cache: &op_cache,
            min_lock_blocks,
            dry_run: false,
        };
        let executor = match Executor::new(&keys, config, &plan.phlo) {
            Ok(executor) => executor,
            Err(error) => return executor_error(json, error),
        };
        let report = match executor.execute(&plan).await {
            Ok(report) => report,
            Err(error) => return executor_error(json, error),
        };
        if let Some(root) = &report.root_uri {
            roots.insert(app.clone(), root.clone());
        }
        let baseline_manifest =
            PathBuf::from("deployments").join(format!("{network}-baseline.json"));
        if let Err(error) = record_install_app(
            registry_path,
            network,
            &profile,
            &observed,
            &plan,
            &report,
            &baseline_manifest,
        ) {
            return fail(json, "Io", Some("install"), &error, 2);
        }
        reports.push(json!({"app": &app, "report": &report}));
        if !json {
            println!(
                "baseline run {network}: {app} {}",
                reports.last().map(|_| "").unwrap_or("")
            );
        }
    }
    let manifest = json!({
        "schema": "rhobuilder.baseline-manifest/v1",
        "network": network,
        "networkId": observed.network_id.clone(),
        "genesisBlockHash": observed.genesis_block_hash,
        "identityDigest": identity_digest(&profile, &observed),
        "planDigest": plan_digest,
        "apps": reports,
    });
    let out = PathBuf::from("deployments").join(format!("{network}-baseline.json"));
    if let Some(parent) = out.parent() {
        if let Err(error) = std::fs::create_dir_all(parent) {
            return fail(json, "Io", None, &error.to_string(), 2);
        }
    }
    if let Err(error) = std::fs::write(
        &out,
        serde_json::to_string_pretty(&manifest).unwrap_or_default() + "\n",
    ) {
        return fail(json, "Io", None, &error.to_string(), 2);
    }
    if json {
        return print_json(json!({
            "schema": rhobuilder_core::schema("baseline-execute"),
            "ok": true,
            "network": network,
            "status": "verified",
            "manifest": out.display().to_string(),
            "result": manifest,
        }));
    }
    println!("baseline run {network}: verified; wrote {}", out.display());
    ExitCode::SUCCESS
}

#[allow(clippy::too_many_arguments)]
async fn baseline_verify(
    json: bool,
    registry_path: &Path,
    network: &str,
    deep: bool,
    keys_path: Option<&Path>,
    legacy_signing: bool,
    allow_live: bool,
    confirm: Option<&str>,
) -> ExitCode {
    let (profile, observed, checks) = match probe_checked(json, registry_path, network).await {
        Ok(value) => value,
        Err(code) => return code,
    };
    if let Some(code) = legacy_refusal(json, network, legacy_signing) {
        return code;
    }
    if deep && network != "devnet" {
        if !allow_live {
            return fail(
                json,
                "LiveExecutionGated",
                None,
                "testnet deep verification signs Root reads and needs --allow-live",
                5,
            );
        }
        let expected = confirm_token(&profile, &observed, None);
        if confirm != Some(expected.as_str()) {
            return fail(
                json,
                "ConfirmationMismatch",
                Some("confirm"),
                &format!("pass --confirm '{expected}'"),
                5,
            );
        }
        if let Some(code) = campaign_or_fail(json, registry_path, network, &profile, &observed, &[])
        {
            return code;
        }
    }
    let apps = app_list(None);
    let client = if deep {
        let Some(keys_path) = keys_path else {
            return fail(json, "MissingKey", Some("keys"), "--deep needs --keys", 6);
        };
        let keys_path = match checked_keys_path(keys_path, network) {
            Ok(path) => path,
            Err(error) => return fail(json, "UnsafeKeyPath", Some("keys"), &error, 6),
        };
        if let Err(error) = keystore::assert_safe_for(&keys_path, network) {
            return fail(json, "UnsafeKey", Some("keys"), &error.to_string(), 6);
        }
        let keys = match keystore::load(&keys_path) {
            Ok(keys) => keys,
            Err(error) => return fail(json, "Keystore", Some("keys"), &error.to_string(), 6),
        };
        let key = match keys.key("deployer") {
            Ok(key) => key,
            Err(error) => return fail(json, "MissingKey", Some("keys"), &error.to_string(), 6),
        };
        match rhobuilder_chain::signing_client(&profile, key, 1_000_000, 1, legacy_signing) {
            Ok(client) => Some(client),
            Err(error) => return fail(json, "SigningIdentity", None, &error.to_string(), 5),
        }
    } else {
        None
    };
    let op_cache = default_op_cache(network, &profile, Some("verify"));
    let mut results = Vec::new();
    let mut ok = true;
    for app in &apps {
        let plan = match load_install_plan(registry_path, app) {
            Ok(plan) => plan,
            Err(error) => return fail(json, "InstallPlanError", Some("app"), &error, 2),
        };
        let state_path = PathBuf::from(".ops")
            .join("state")
            .join(format!("{network}-{app}.json"));
        let state: Value = match std::fs::read_to_string(&state_path) {
            Ok(text) => match serde_json::from_str(&text) {
                Ok(value) => value,
                Err(error) => {
                    ok = false;
                    results.push(json!({
                        "app": app,
                        "status": "corrupt",
                        "state": state_path,
                        "detail": error.to_string(),
                    }));
                    continue;
                }
            },
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                ok = false;
                results.push(json!({"app": app, "status": "missing", "state": state_path}));
                continue;
            }
            Err(error) => {
                ok = false;
                results.push(json!({
                    "app": app,
                    "status": "unreadable",
                    "state": state_path,
                    "detail": error.to_string(),
                }));
                continue;
            }
        };
        let root = state.get("rootUri").and_then(Value::as_str);
        let Some(root) = root else {
            ok = false;
            results.push(json!({"app": app, "status": "missing-root", "state": state_path}));
            continue;
        };
        let recorded_genesis = state.get("genesisBlockHash").and_then(Value::as_str);
        if let (Some(recorded), Some(current)) =
            (recorded_genesis, observed.genesis_block_hash.as_deref())
        {
            if recorded != current {
                ok = false;
                results.push(json!({
                    "app": app,
                    "status": "previous-genesis",
                    "root": root,
                    "recordedGenesis": recorded,
                    "observedGenesis": current,
                }));
                continue;
            }
        }
        if let Some(client) = &client {
            match rhobuilder_chain::root::verify_keys_report(
                client,
                root,
                &plan.required_keys,
                plan.resolve_arity,
                &op_cache,
            )
            .await
            {
                Ok(verification) => {
                    let missing = verification.missing.clone();
                    if !missing.is_empty() {
                        ok = false;
                    }
                    results.push(json!({
                        "app": app,
                        "status": if missing.is_empty() { "verified" } else { "missing-keys" },
                        "root": root,
                        "missing": missing,
                        "deployId": verification.deploy_id,
                        "finalized": verification.finalized,
                        "finalizedBlockHash": verification.block_hash,
                        "finalizedBlockNumber": verification.block_number,
                        "signingScheme": verification.signing_scheme,
                        "genesisBlockHash": verification.genesis_block_hash,
                    }));
                }
                Err(error) => {
                    ok = false;
                    results.push(json!({
                        "app": app,
                        "status": "not_run",
                        "root": root,
                        "error": error.to_string(),
                    }));
                }
            }
        } else {
            results.push(json!({"app": app, "status": "state-present", "root": root}));
        }
    }
    let envelope = json!({
        "schema": rhobuilder_core::schema("baseline-verify"),
        "ok": ok,
        "network": network,
        "identity": {"observed": observed, "checks": checks},
        "deep": deep,
        "results": results,
        "note": "a stored manifest is evidence, not authority; deep verification is a signed Root read",
    });
    if json {
        if let Err(error) = emit_json(&envelope) {
            eprintln!("rhobuilder: cannot encode JSON: {error}");
            return ExitCode::from(1);
        }
    } else {
        println!(
            "baseline verify {network}: {} ({} app(s), deep={deep})",
            if ok { "ok" } else { "failed" },
            results.len()
        );
    }
    if ok {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(1)
    }
}

fn app_slug(project: &Path) -> Result<String, String> {
    let path = project.join(".rhobuilder.json");
    let text =
        std::fs::read_to_string(&path).map_err(|error| format!("{}: {error}", path.display()))?;
    let value: Value =
        serde_json::from_str(&text).map_err(|error| format!("{}: {error}", path.display()))?;
    value
        .get("app")
        .and_then(|app| app.get("slug"))
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| format!("{} has no app.slug", path.display()))
}

fn app_plan(project: &Path) -> Result<(InstallPlan, PathBuf), String> {
    let slug = app_slug(project)?;
    let contracts = project.join("contracts").join("src");
    let manifest_path = project.join(".rhobuilder-contracts.json");
    if manifest_path.is_file() {
        let text = std::fs::read_to_string(&manifest_path)
            .map_err(|error| format!("{}: {error}", manifest_path.display()))?;
        let value: Value = serde_json::from_str(&text)
            .map_err(|error| format!("{}: {error}", manifest_path.display()))?;
        let array = |key: &str| -> Vec<String> {
            value
                .get(key)
                .and_then(Value::as_array)
                .map(|items| {
                    items
                        .iter()
                        .filter_map(Value::as_str)
                        .map(str::to_string)
                        .collect()
                })
                .unwrap_or_default()
        };
        let mut steps = Vec::new();
        for item in value
            .get("steps")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            let name = item
                .get("name")
                .and_then(Value::as_str)
                .ok_or_else(|| "contract manifest step has no name".to_string())?;
            let term = item
                .get("term")
                .and_then(Value::as_str)
                .ok_or_else(|| format!("contract manifest step {name} has no term"))?;
            let mut captures = Vec::new();
            for capture in item
                .get("captures")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
            {
                let placeholder = capture
                    .get("placeholder")
                    .and_then(Value::as_str)
                    .ok_or_else(|| "capture has no placeholder".to_string())?;
                let from = capture
                    .get("from")
                    .and_then(Value::as_str)
                    .unwrap_or("uris");
                captures.push(executor::Capture {
                    placeholder: placeholder.to_string(),
                    from: from.to_string(),
                    key: capture
                        .get("key")
                        .and_then(Value::as_str)
                        .map(str::to_string),
                    index: capture
                        .get("index")
                        .and_then(Value::as_u64)
                        .map(|index| index as usize),
                });
            }
            steps.push(executor::PlanStep {
                name: name.to_string(),
                term: term.to_string(),
                root: item.get("root").and_then(Value::as_bool).unwrap_or(false),
                placeholders: Vec::new(),
                captures,
            });
        }
        let plan = InstallPlan {
            schema: "rhobuilder.install-plan/v1".to_string(),
            app: slug,
            repo: String::new(),
            commit: "local".to_string(),
            source_root: "contracts/src".to_string(),
            root_key: value
                .get("rootKey")
                .and_then(Value::as_str)
                .unwrap_or("component:root")
                .to_string(),
            resolve_arity: 3,
            phlo: executor::PlanPhlo {
                limit: 4_000_000,
                price: 1,
            },
            dependencies: array("dependencies"),
            required_keys: array("requiredKeys"),
            placeholders: Vec::new(),
            steps,
        };
        return Ok((plan, contracts));
    }
    let mut files: Vec<PathBuf> = std::fs::read_dir(&contracts)
        .map_err(|error| format!("{}: {error}", contracts.display()))?
        .filter_map(Result::ok)
        .map(|entry| entry.path())
        .filter(|path| path.extension().and_then(|ext| ext.to_str()) == Some("rho"))
        .collect();
    files.sort();
    if files.is_empty() {
        return Err(format!("{} has no Rholang terms", contracts.display()));
    }
    if let Some(index) = files
        .iter()
        .position(|path| path.file_name().and_then(|name| name.to_str()) == Some("00_root.rho"))
    {
        let root = files.remove(index);
        files.push(root);
    }
    let mut steps = Vec::new();
    for path in &files {
        let term = path
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or_else(|| format!("bad term path {}", path.display()))?
            .to_string();
        let stem = path
            .file_stem()
            .and_then(|name| name.to_str())
            .unwrap_or("term");
        let mut captures = Vec::new();
        let placeholder = match stem {
            "10_dispute" => Some("__DISPUTE_URI__"),
            "40_payments" => Some("__PAYMENTS_URI__"),
            "booking-adapter" => Some("__BOOKING_ADAPTER_URI__"),
            "cover-adapter" => Some("__COVER_ADAPTER_URI__"),
            _ => None,
        };
        if let Some(placeholder) = placeholder {
            captures.push(executor::Capture {
                placeholder: placeholder.to_string(),
                from: "uris".to_string(),
                key: None,
                index: Some(0),
            });
        }
        steps.push(executor::PlanStep {
            name: stem.to_string(),
            term,
            root: stem == "00_root",
            placeholders: Vec::new(),
            captures,
        });
    }
    let plan = InstallPlan {
        schema: "rhobuilder.install-plan/v1".to_string(),
        app: slug,
        repo: String::new(),
        commit: "local".to_string(),
        source_root: "contracts/src".to_string(),
        root_key: "component:root".to_string(),
        resolve_arity: 3,
        phlo: executor::PlanPhlo {
            limit: 4_000_000,
            price: 1,
        },
        dependencies: vec!["r-cash".into(), "r-share".into(), "r-sure".into()],
        required_keys: vec![
            "component:root".into(),
            "component:dispute-factory".into(),
            "component:payments".into(),
            "component:booking-adapter".into(),
            "component:cover-adapter".into(),
        ],
        placeholders: Vec::new(),
        steps,
    };
    Ok((plan, contracts))
}

#[derive(Debug, Default)]
struct RootResolution {
    roots: BTreeMap<String, String>,
    /// Release and install disagree about an app root; the caller must refuse.
    conflicts: Vec<String>,
    /// Roots or a manifest bound to a different genesis; they are ignored.
    previous_genesis: Vec<String>,
}

fn root_is_usable(
    root: &str,
    evidence: &Value,
    network: &str,
    observed_genesis: Option<&str>,
) -> bool {
    if !root.starts_with("rho:id:") || root.len() <= "rho:id:".len() {
        return false;
    }
    if network == "devnet" {
        // Devnet manifests written before root evidence existed remain usable locally.
        return true;
    }
    evidence.get("finalized").and_then(Value::as_bool) == Some(true)
        && evidence.get("genesisBlockHash").and_then(Value::as_str) == observed_genesis
        && evidence
            .get("deployId")
            .and_then(Value::as_str)
            .is_some_and(|value| !value.is_empty())
}

fn network_roots_report(
    registry: &Path,
    network: &str,
    observed_genesis: Option<&str>,
) -> RootResolution {
    let mut report = RootResolution::default();

    // Release roots win. A reset invalidates them even when the endpoint stays the same.
    if network == "testnet" {
        let release = read_json_file(&registry.join("networks").join("testnet.release.json"));
        let profile = read_json_file(&registry.join("networks").join("testnet.json"));
        if let (Ok(release), Ok(profile)) = (release, profile) {
            let identity_matches = ["networkId", "shardId", "genesisBlockHash", "endpoint"]
                .iter()
                .all(|field| {
                    release
                        .get(field)
                        .and_then(Value::as_str)
                        .is_some_and(|pin| {
                            !pin.is_empty()
                                && profile.get(field).and_then(Value::as_str) == Some(pin)
                        })
                });
            let genesis_matches = observed_genesis.is_none_or(|observed| {
                release.get("genesisBlockHash").and_then(Value::as_str) == Some(observed)
            });
            if release["schema"] != "rholo.client-release/v1"
                || !identity_matches
                || !genesis_matches
            {
                report
                    .previous_genesis
                    .push("testnet.release.json does not match the current genesis".to_string());
            } else if let Some(apps) = release["roots"].as_object() {
                for (app, entry) in apps {
                    let Some(uri) = entry["uri"]
                        .as_str()
                        .and_then(|uri| uri.strip_prefix("rho:id:"))
                    else {
                        continue;
                    };
                    let evidence = entry["evidence"].as_str().unwrap_or("");
                    if !uri.is_empty() && evidence.starts_with("https://") {
                        report.roots.insert(app.clone(), format!("rho:id:{uri}"));
                    }
                }
            }
        }
    }

    // Verified install roots are usable on every network. A manifest from another genesis
    // is ignored wholesale; an individual app needs finalized evidence.
    let install = registry.join("install").join(format!("{network}.json"));
    if let Some(value) = std::fs::read_to_string(&install)
        .ok()
        .and_then(|text| serde_json::from_str::<Value>(&text).ok())
    {
        let manifest_genesis = value.get("genesisBlockHash").and_then(Value::as_str);
        let genesis_matches = match (manifest_genesis, observed_genesis) {
            // Older devnet manifests predate the genesis field; they remain local evidence.
            (None, _) => network == "devnet",
            (Some(recorded), Some(observed)) => recorded == observed,
            (Some(_), None) => false,
        };
        if !genesis_matches {
            report.previous_genesis.push(format!(
                "install/{network}.json is bound to genesis {}",
                manifest_genesis.unwrap_or("none")
            ));
        } else if let Some(apps) = value.get("apps").and_then(Value::as_object) {
            for (app, entry) in apps {
                if entry.get("verified").and_then(Value::as_bool) != Some(true)
                    || entry.get("status").and_then(Value::as_str) != Some("verified")
                {
                    continue;
                }
                let Some(root) = entry.get("root").and_then(Value::as_str) else {
                    continue;
                };
                let evidence = entry.get("evidence").cloned().unwrap_or(Value::Null);
                if !root_is_usable(root, &evidence, network, observed_genesis) {
                    continue;
                }
                if let Some(existing) = report.roots.get(app) {
                    if existing != root {
                        report.conflicts.push(format!(
                            "{app}: release {existing} and install {root} disagree"
                        ));
                    }
                    continue;
                }
                report.roots.insert(app.clone(), root.to_string());
            }
        }
    }

    // A devnet profile can still name its own verified roots when no install manifest exists.
    if network == "devnet" && report.roots.is_empty() {
        if let Ok(value) = read_json_file(&registry.join("networks").join("devnet.json")) {
            if let Some(apps) = value.get("roots").and_then(Value::as_object) {
                for (app, entry) in apps {
                    if entry.get("verified").and_then(Value::as_bool) != Some(true) {
                        continue;
                    }
                    if let Some(root) = entry
                        .get("root")
                        .or_else(|| entry.get("committedManifest"))
                        .and_then(Value::as_str)
                    {
                        report.roots.insert(app.clone(), root.to_string());
                    }
                }
            }
        }
    }
    report
}

/// Merge one verified app into `registry/install/{network}.json`. A manifest bound to a
/// different genesis is replaced rather than merged: its roots belong to another chain.
fn record_install_app(
    registry: &Path,
    network: &str,
    profile: &rhobuilder_chain::NetworkProfile,
    observed: &rhobuilder_chain::NetworkObservation,
    plan: &InstallPlan,
    report: &InstallReport,
    manifest_path: &Path,
) -> Result<PathBuf, String> {
    if !report.verified {
        return Err(format!(
            "{} is not verified; refusing to record it",
            plan.app
        ));
    }
    let genesis = observed
        .genesis_block_hash
        .as_deref()
        .or(profile.genesis_block_hash.as_deref());
    let network_id = observed
        .network_id
        .as_deref()
        .or(profile.network_id.as_deref());
    let path = registry.join("install").join(format!("{network}.json"));
    let mut manifest = read_json_file(&path).unwrap_or_else(|_| {
        json!({
            "schema": "rhobuilder.install-manifest/v1",
            "network": network,
        })
    });
    let recorded_genesis = manifest.get("genesisBlockHash").and_then(Value::as_str);
    let recorded_network = manifest.get("networkId").and_then(Value::as_str);
    let same_chain = manifest.get("network").and_then(Value::as_str) == Some(network)
        && recorded_genesis.is_none_or(|recorded| Some(recorded) == genesis)
        && recorded_network.is_none_or(|recorded| Some(recorded) == network_id);
    if same_chain {
        // Older devnet manifests predate the genesis field; stamp it without dropping apps.
        manifest["networkId"] = json!(network_id);
        manifest["shardId"] = json!(observed
            .shard_id
            .as_deref()
            .unwrap_or(profile.shard_id.as_str()));
        manifest["genesisBlockHash"] = json!(genesis);
    } else {
        manifest = json!({
            "schema": "rhobuilder.install-manifest/v1",
            "network": network,
            "networkId": network_id,
            "shardId": observed.shard_id.as_deref().unwrap_or(profile.shard_id.as_str()),
            "genesisBlockHash": genesis,
            "apps": {},
        });
    }
    let entry = json!({
        "commit": plan.commit,
        "root": report.root_uri,
        "status": "verified",
        "verified": true,
        "steps": report.steps,
        "evidence": report.root_evidence,
        "manifest": manifest_path.display().to_string(),
    });
    let apps = manifest
        .get_mut("apps")
        .and_then(Value::as_object_mut)
        .ok_or_else(|| format!("{} has no apps map", path.display()))?;
    apps.insert(plan.app.clone(), entry);
    let index = install_index(registry)?;
    let installed = index.keys().all(|app| {
        apps.get(app)
            .and_then(|entry| entry.get("verified"))
            .and_then(Value::as_bool)
            == Some(true)
    });
    manifest["status"] = json!(if installed { "installed" } else { "partial" });
    // Drop the placeholder note once a real entry exists.
    manifest.as_object_mut().map(|object| object.remove("note"));
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("{}: {error}", parent.display()))?;
    }
    let tmp = path.with_extension("json.tmp");
    std::fs::write(
        &tmp,
        serde_json::to_string_pretty(&manifest).map_err(|error| error.to_string())? + "\n",
    )
    .map_err(|error| format!("{}: {error}", tmp.display()))?;
    std::fs::rename(&tmp, &path).map_err(|error| format!("{}: {error}", path.display()))?;
    Ok(path)
}

fn app_values(roots: &BTreeMap<String, String>, dummy: bool) -> BTreeMap<String, String> {
    let mut values = if dummy {
        executor::dummy_values()
    } else {
        BTreeMap::new()
    };
    for (app, root) in roots {
        let key = match app.as_str() {
            "r-cash" => "__RCASH_ROOT_URI__",
            "r-gen" => "__RGEN_ROOT_URI__",
            "r-share" => "__RSHARE_ROOT_URI__",
            "r-sure" => "__RSURE_ROOT_URI__",
            "r-print" => "__RPRINT_ROOT_URI__",
            _ => continue,
        };
        values.insert(key.to_string(), root.clone());
    }
    values
}

fn demo_project(project: &Path) -> bool {
    let manifest_demo = read_json_file(&project.join(".rhobuilder.json"))
        .ok()
        .and_then(|value| value.get("demo").and_then(Value::as_bool))
        .unwrap_or(false);
    let provenance_demo = read_json_file(&project.join("provenance.json"))
        .ok()
        .and_then(|value| value.get("subject").cloned())
        .and_then(|value| value.get("demo").and_then(Value::as_bool))
        .unwrap_or(false);
    let design_demo = read_json_file(&project.join("design.json"))
        .ok()
        .map(|value| {
            value.get("demo").and_then(Value::as_bool) == Some(true)
                || value.get("workMode").and_then(Value::as_str) == Some("vibe")
        })
        .unwrap_or(false);
    manifest_demo || provenance_demo || design_demo
}

fn demo_refusal(json: bool) -> ExitCode {
    fail(
        json,
        "DemoProject",
        Some("project"),
        "this project is marked demo; complete SysDev/End-to-end verification and remove the demo marker before deploy",
        5,
    )
}

fn default_wallet_path() -> PathBuf {
    PathBuf::from(".ops").join("wallet").join("wallet.json")
}

fn wallet_out(out: Option<&Path>) -> PathBuf {
    out.map(Path::to_path_buf)
        .unwrap_or_else(default_wallet_path)
}

fn read_password_stdin() -> Result<String, String> {
    let stdin = std::io::stdin();
    let mut line = String::new();
    stdin
        .lock()
        .read_line(&mut line)
        .map_err(|e| format!("cannot read stdin: {e}"))?;
    let password = line.trim_end_matches(['\r', '\n']);
    if password.is_empty() {
        return Err("wallet password is empty".into());
    }
    Ok(password.to_string())
}

fn read_stdin_json() -> Result<Value, String> {
    let mut text = String::new();
    std::io::stdin()
        .read_to_string(&mut text)
        .map_err(|e| format!("cannot read stdin: {e}"))?;
    serde_json::from_str(&text).map_err(|e| format!("stdin is not JSON: {e}"))
}

fn wallet_error(json: bool, error: wallet::WalletError) -> ExitCode {
    let (kind, code) = match error {
        wallet::WalletError::WrongPassword => ("WrongPassword", 6),
        wallet::WalletError::WeakPassword => ("WeakPassword", 2),
        wallet::WalletError::Exists(_) => ("WalletExists", 6),
        wallet::WalletError::Missing(_) => ("WalletMissing", 2),
        _ => ("Wallet", 6),
    };
    fail(json, kind, None, &error.to_string(), code)
}

fn funding_kind(error: &funding::FundingError) -> &'static str {
    match error {
        funding::FundingError::Timeout => "FundingTimeout",
        funding::FundingError::RateLimited => "RateLimited",
        funding::FundingError::FaucetRefused { .. } => "FaucetRefused",
        funding::FundingError::Degraded(_) => "NodeDegraded",
        _ => "FundingError",
    }
}

fn funding_error(json: bool, error: funding::FundingError) -> ExitCode {
    fail(json, funding_kind(&error), None, &error.to_string(), 4)
}

fn wallet_create(json: bool, out: Option<&Path>, password_stdin: bool, force: bool) -> ExitCode {
    if !password_stdin {
        return fail(
            json,
            "Usage",
            Some("password-stdin"),
            "wallet create needs --password-stdin",
            2,
        );
    }
    let password = match read_password_stdin() {
        Ok(password) => password,
        Err(error) => return fail(json, "Usage", Some("password-stdin"), &error, 2),
    };
    let path = wallet_out(out);
    match wallet::create(&path, &password, force) {
        Ok(status) => {
            if json {
                print_json(json!({
                    "schema": rhobuilder_core::schema("wallet-create"),
                    "ok": true,
                    "path": path.display().to_string(),
                    "address": status.address,
                    "ethAddress": status.eth_address,
                }))
            } else {
                println!("wallet: created {} ({})", status.address, path.display());
                ExitCode::SUCCESS
            }
        }
        Err(error) => wallet_error(json, error),
    }
}

fn wallet_import(json: bool, out: Option<&Path>, stdin: bool, force: bool) -> ExitCode {
    if !stdin {
        return fail(
            json,
            "Usage",
            Some("stdin"),
            "wallet import needs --stdin",
            2,
        );
    }
    let value = match read_stdin_json() {
        Ok(value) => value,
        Err(error) => return fail(json, "Usage", Some("stdin"), &error, 2),
    };
    let password = value.get("password").and_then(Value::as_str).unwrap_or("");
    if password.is_empty() {
        return fail(json, "Usage", Some("password"), "stdin needs a password", 2);
    }
    let source = match (value.get("secret"), value.get("keystore")) {
        (Some(secret), None) => match secret.as_str() {
            Some(secret) => wallet::ImportSource::SecretHex(secret.to_string()),
            None => {
                return fail(
                    json,
                    "Usage",
                    Some("secret"),
                    "secret must be a hex string",
                    2,
                )
            }
        },
        (None, Some(keystore)) => wallet::ImportSource::V3Keystore(
            keystore
                .as_str()
                .map(str::to_string)
                .unwrap_or_else(|| keystore.to_string()),
        ),
        _ => {
            return fail(
                json,
                "Usage",
                Some("stdin"),
                "stdin needs exactly one of secret or keystore",
                2,
            )
        }
    };
    let path = wallet_out(out);
    match wallet::import(&path, password, source, force) {
        Ok(status) => {
            if json {
                print_json(json!({
                    "schema": rhobuilder_core::schema("wallet-import"),
                    "ok": true,
                    "path": path.display().to_string(),
                    "address": status.address,
                    "ethAddress": status.eth_address,
                }))
            } else {
                println!("wallet: imported {} ({})", status.address, path.display());
                ExitCode::SUCCESS
            }
        }
        Err(error) => wallet_error(json, error),
    }
}

fn wallet_status(json: bool, out: Option<&Path>) -> ExitCode {
    let path = wallet_out(out);
    match wallet::status(&path) {
        Ok(status) => {
            if json {
                print_json(json!({
                    "schema": rhobuilder_core::schema("wallet-status"),
                    "ok": true,
                    "configured": true,
                    "path": path.display().to_string(),
                    "address": status.address,
                    "ethAddress": status.eth_address,
                }))
            } else {
                println!("wallet: {} ({})", status.address, path.display());
                ExitCode::SUCCESS
            }
        }
        Err(wallet::WalletError::Missing(_)) => {
            if json {
                print_json(json!({
                    "schema": rhobuilder_core::schema("wallet-status"),
                    "ok": true,
                    "configured": false,
                    "path": path.display().to_string(),
                }))
            } else {
                println!("wallet: none ({})", path.display());
                ExitCode::SUCCESS
            }
        }
        Err(error) => wallet_error(json, error),
    }
}

fn wallet_unlock(json: bool, out: Option<&Path>, password_stdin: bool) -> ExitCode {
    if !password_stdin {
        return fail(
            json,
            "Usage",
            Some("password-stdin"),
            "wallet unlock needs --password-stdin",
            2,
        );
    }
    let path = wallet_out(out);
    let password = match read_password_stdin() {
        Ok(password) => password,
        Err(error) => return fail(json, "Usage", Some("password-stdin"), &error, 2),
    };
    if let Err(error) = wallet::unlock(&path, &password) {
        return wallet_error(json, error);
    }
    match wallet::status(&path) {
        Ok(status) => {
            if json {
                print_json(json!({
                    "schema": rhobuilder_core::schema("wallet-unlock"),
                    "ok": true,
                    "path": path.display().to_string(),
                    "address": status.address,
                    "ethAddress": status.eth_address,
                    "verified": true,
                    "persisted": false,
                    "note": "The password is verified for this process only; later commands still need --password-stdin.",
                }))
            } else {
                println!(
                    "wallet password verified for {}; this process exits, so later commands still need --password-stdin",
                    status.address
                );
                ExitCode::SUCCESS
            }
        }
        Err(error) => wallet_error(json, error),
    }
}

fn wallet_read_endpoint(
    profile: &rhobuilder_chain::NetworkProfile,
    network: &str,
) -> Option<String> {
    if let Ok(url) = std::env::var("RHOBUILDER_EXPLORE_URL") {
        let url = url.trim().trim_end_matches('/');
        let tenant_network = std::env::var("RHOBUILDER_TENANT_NETWORK").unwrap_or_default();
        if !url.is_empty() && tenant_network == network {
            return Some(url.to_string());
        }
    }
    profile
        .explore_endpoint
        .clone()
        .or_else(|| profile.endpoint.clone())
}

async fn wallet_balance(
    json: bool,
    registry_path: &Path,
    network: &str,
    out: Option<&Path>,
    password_stdin: bool,
    address: Option<&str>,
) -> ExitCode {
    if network == "mainnet" {
        if let Some((kind, message)) = mainnet_refusal(registry_path) {
            return fail(json, &kind, Some("activation"), &message, 2);
        }
    }
    if address.is_none() && !password_stdin {
        return fail(
            json,
            "Usage",
            Some("password-stdin"),
            "wallet balance needs --password-stdin or --address",
            2,
        );
    }
    let profile_path = registry_path
        .join("networks")
        .join(format!("{network}.json"));
    let profile = match rhobuilder_chain::load_profile(&profile_path) {
        Ok(profile) => profile,
        Err(error) => {
            return fail(
                json,
                "ProfileError",
                None,
                &format!("{}: {error}", profile_path.display()),
                2,
            )
        }
    };
    let Some(endpoint) = wallet_read_endpoint(&profile, network) else {
        return fail(
            json,
            "NoEndpoint",
            None,
            &format!("{network} has no endpoint: {}", profile.deploy),
            2,
        );
    };
    if profile.status != "live" && profile.status != "local" {
        return fail(
            json,
            "NetworkGated",
            None,
            &format!("{network} is {}", profile.status),
            2,
        );
    }
    let (address, source) = match address {
        Some(address) => {
            if !wallet::is_rev_address(address) {
                return fail(
                    json,
                    "InvalidAddress",
                    Some("address"),
                    &format!("{address} is not a REV address"),
                    2,
                );
            }
            (address.to_string(), "address")
        }
        None => {
            let path = match checked_keys_path(&wallet_out(out), network) {
                Ok(path) => path,
                Err(error) => return fail(json, "UnsafeKeyPath", Some("wallet"), &error, 6),
            };
            let password = match read_password_stdin() {
                Ok(password) => password,
                Err(error) => return fail(json, "Usage", Some("password-stdin"), &error, 2),
            };
            let keys = match wallet::unlock(&path, &password) {
                Ok(keys) => keys,
                Err(error) => return wallet_error(json, error),
            };
            let deployer = match keys.key("deployer") {
                Ok(key) => key,
                Err(error) => {
                    return fail(json, "MissingKey", Some("wallet"), &error.to_string(), 6)
                }
            };
            let address = match deployer.rev_address() {
                Ok(address) => address,
                Err(error) => return fail(json, "Wallet", Some("wallet"), &error.to_string(), 6),
            };
            (address, "wallet")
        }
    };
    let client = match ChainClient::reader(endpoint.clone()) {
        Ok(client) => client,
        Err(error) => return fail(json, "NodeUnavailable", None, &error.to_string(), 4),
    };
    let drops = match client.native_rev_balance(&address).await {
        Ok(drops) => drops,
        Err(error) => return fail(json, "NodeUnavailable", None, &error.to_string(), 4),
    };
    let rev = drops as f64 / 100_000_000.0;
    if json {
        print_json(json!({
            "schema": rhobuilder_core::schema("wallet-balance"),
            "ok": true,
            "network": network,
            "address": address,
            "balanceDrops": drops,
            "balanceRev": rev,
            "source": source,
            "endpoint": endpoint,
        }))
    } else {
        println!("wallet balance {network}: {rev} REV ({drops} drops) at {address}");
        ExitCode::SUCCESS
    }
}

fn wallet_address(json: bool, eth: &str) -> ExitCode {
    let text = eth.trim();
    let stripped = text
        .strip_prefix("0x")
        .or_else(|| text.strip_prefix("0X"))
        .unwrap_or(text);
    if stripped.len() != 40 || !stripped.chars().all(|ch| ch.is_ascii_hexdigit()) {
        return fail(
            json,
            "InvalidAddress",
            Some("eth"),
            "expected a 20-byte hex Ethereum address",
            2,
        );
    }
    let eth_address = stripped.to_ascii_lowercase();
    let address = match wallet::rev_address_from_eth(&eth_address) {
        Ok(address) => address,
        Err(error) => return fail(json, "InvalidAddress", Some("eth"), &error.to_string(), 2),
    };
    if json {
        print_json(json!({
            "schema": rhobuilder_core::schema("wallet-address"),
            "ok": true,
            "ethAddress": eth_address,
            "address": address,
        }))
    } else {
        println!("wallet address: {address} (eth {eth_address})");
        ExitCode::SUCCESS
    }
}

fn wallet_export_keystore(
    json: bool,
    out: Option<&Path>,
    keystore_out: Option<&Path>,
    password_stdin: bool,
) -> ExitCode {
    if !password_stdin {
        return fail(
            json,
            "Usage",
            Some("password-stdin"),
            "wallet export-keystore needs --password-stdin",
            2,
        );
    }
    let path = wallet_out(out);
    let password = match read_password_stdin() {
        Ok(password) => password,
        Err(error) => return fail(json, "Usage", Some("password-stdin"), &error, 2),
    };
    let exported = match wallet::export_keystore(&path, &password) {
        Ok(exported) => exported,
        Err(error) => return wallet_error(json, error),
    };
    if let Some(target) = keystore_out {
        if let Err(error) = wallet::write_export(target, &exported.document) {
            return wallet_error(json, error);
        }
    }
    if json {
        let mut value = json!({
            "schema": rhobuilder_core::schema("wallet-export-keystore"),
            "ok": true,
            "address": exported.address,
            "ethAddress": exported.eth_address,
            "document": exported.document,
        });
        if let Some(target) = keystore_out {
            value["keystorePath"] = Value::String(target.display().to_string());
        }
        print_json(value)
    } else {
        match keystore_out {
            Some(target) => println!(
                "wallet export-keystore: {} -> {}",
                exported.address,
                target.display()
            ),
            None => println!(
                "wallet export-keystore: {} (V3 document ready)",
                exported.address
            ),
        }
        ExitCode::SUCCESS
    }
}

#[allow(clippy::too_many_arguments)]
async fn wallet_fund(
    json: bool,
    registry_path: &Path,
    network: &str,
    out: Option<&Path>,
    password_stdin: bool,
    address: Option<&str>,
    plan: bool,
    execute: bool,
    allow_live: bool,
    confirm: Option<&str>,
) -> ExitCode {
    if network == "mainnet" {
        if let Some((kind, message)) = mainnet_refusal(registry_path) {
            return fail(json, &kind, Some("activation"), &message, 2);
        }
    }
    if plan == execute {
        return fail(
            json,
            "Usage",
            None,
            "wallet fund needs exactly one of --plan or --execute",
            2,
        );
    }
    if address.is_none() && !password_stdin {
        return fail(
            json,
            "Usage",
            Some("password-stdin"),
            "wallet fund needs --password-stdin or --address",
            2,
        );
    }
    if address.is_some() && network == "devnet" {
        return fail(
            json,
            "DevnetAddressOnly",
            Some("address"),
            "devnet funding needs the deploy wallet's public key; unlock the local wallet instead",
            2,
        );
    }
    let profile_path = registry_path
        .join("networks")
        .join(format!("{network}.json"));
    let profile = match rhobuilder_chain::load_profile(&profile_path) {
        Ok(profile) => profile,
        Err(error) => {
            return fail(
                json,
                "ProfileError",
                None,
                &format!("{}: {error}", profile_path.display()),
                2,
            )
        }
    };
    let Some(endpoint) = profile.endpoint.clone() else {
        return fail(
            json,
            "NoEndpoint",
            None,
            &format!("{network} has no endpoint: {}", profile.deploy),
            2,
        );
    };
    let (address, deployer_public) = match address {
        Some(address) => {
            if !wallet::is_rev_address(address) {
                return fail(
                    json,
                    "InvalidAddress",
                    Some("address"),
                    &format!("{address} is not a REV address"),
                    2,
                );
            }
            (address.to_string(), None)
        }
        None => {
            let path = match checked_keys_path(&wallet_out(out), network) {
                Ok(path) => path,
                Err(error) => return fail(json, "UnsafeKeyPath", Some("wallet"), &error, 6),
            };
            let password = match read_password_stdin() {
                Ok(password) => password,
                Err(error) => return fail(json, "Usage", Some("password-stdin"), &error, 2),
            };
            let keys = match wallet::unlock(&path, &password) {
                Ok(keys) => keys,
                Err(error) => return wallet_error(json, error),
            };
            let deployer = match keys.key("deployer") {
                Ok(key) => key,
                Err(error) => {
                    return fail(json, "MissingKey", Some("wallet"), &error.to_string(), 6)
                }
            };
            let public = deployer.public_hex();
            let address = match deployer.rev_address() {
                Ok(address) => address,
                Err(error) => return fail(json, "Wallet", Some("wallet"), &error.to_string(), 6),
            };
            (address, Some(public))
        }
    };
    if network == "devnet" {
        let amount = funding::devnet_amount(10);
        if !execute {
            let value = json!({
                "schema": rhobuilder_core::schema("wallet-fund-plan"),
                "ok": true,
                "network": network,
                "address": address,
                "amount": amount,
                "source": "in-container validator",
            });
            if json {
                return print_json(value);
            }
            println!("wallet fund {network}: {amount} drops to {address}");
            return ExitCode::SUCCESS;
        }
        let container =
            std::env::var("RHOBUILDER_CONTAINER").unwrap_or_else(|_| "devnet-bootstrap".into());
        let key_path = std::env::var("RHOBUILDER_KEY_PATH")
            .unwrap_or_else(|_| "/var/lib/rnode/validator.hex".into());
        let Some(public) = deployer_public else {
            return fail(
                json,
                "DevnetAddressOnly",
                Some("address"),
                "devnet funding needs the deploy wallet's public key; unlock the local wallet instead",
                2,
            );
        };
        let request = funding::DevnetFundRequest {
            node_url: &endpoint,
            container: &container,
            shard: &profile.shard_id,
            key_path: &key_path,
            target_public: &public,
            target_address: &address,
            amount,
            timeout: std::time::Duration::from_secs(180),
        };
        return match funding::fund_devnet(request).await {
            Ok(report) => {
                if json {
                    print_json(json!({
                        "schema": rhobuilder_core::schema("wallet-fund"),
                        "ok": true,
                        "network": network,
                        "deployId": report.deploy_id,
                        "status": report.status,
                        "amount": report.amount,
                        "address": report.address,
                    }))
                } else {
                    println!(
                        "wallet fund {network}: {} drops to {} ({})",
                        report.amount, report.address, report.status
                    );
                    ExitCode::SUCCESS
                }
            }
            Err(error) => funding_error(json, error),
        };
    }
    if profile.faucet.is_none() {
        return fail(
            json,
            "NoFaucet",
            None,
            &format!("{network} has no public faucet"),
            2,
        );
    }
    let drip = profile
        .faucet
        .as_ref()
        .and_then(|faucet| faucet.amount)
        .unwrap_or(30_000_000);
    let observed = match rhobuilder_chain::probe(&profile).await {
        Ok(observed) => observed,
        Err(error) => {
            let (kind, code) = match &error {
                rhobuilder_chain::ProbeError::Gated { .. } => ("NetworkGated", 2),
                rhobuilder_chain::ProbeError::NoEndpoint { .. } => ("NoEndpoint", 2),
                rhobuilder_chain::ProbeError::Http(_) => ("NodeUnavailable", 4),
                _ => ("BadResponse", 4),
            };
            return fail(json, kind, None, &error.to_string(), code);
        }
    };
    let faucet_plan = funding::faucet_plan(&address, drip);
    let expected = confirm_token(&profile, &observed, None);
    if !execute {
        let mut value = faucet_plan;
        if let Some(object) = value.as_object_mut() {
            object.insert("confirmation".into(), Value::String(expected));
        }
        if json {
            return print_json(value);
        }
        println!("wallet fund {network}: one faucet drip of {drip} drops to {address}");
        return ExitCode::SUCCESS;
    }
    if !allow_live {
        return fail(
            json,
            "LiveExecutionGated",
            None,
            "testnet funding needs --allow-live",
            5,
        );
    }
    if confirm != Some(expected.as_str()) {
        return fail(
            json,
            "ConfirmationMismatch",
            Some("confirm"),
            &format!("pass --confirm '{expected}'"),
            5,
        );
    }
    // A faucet drip is not a deploy. The public faucet enforces one drip per
    // address and its own rate limits; the campaign gate belongs to deploys.
    let faucet_path = profile
        .faucet
        .as_ref()
        .and_then(|faucet| faucet.path.as_deref())
        .unwrap_or("/api/faucet");
    match funding::faucet_drip(&endpoint, faucet_path, &address).await {
        Ok(value) => {
            if json {
                let deploy_id = value.get("deployId").cloned().unwrap_or(Value::Null);
                let amount = value.get("amount").and_then(Value::as_i64).unwrap_or(drip);
                print_json(json!({
                    "schema": rhobuilder_core::schema("wallet-fund"),
                    "ok": true,
                    "network": network,
                    "address": address,
                    "amount": amount,
                    "deployId": deploy_id,
                    "faucet": value,
                }))
            } else {
                println!("wallet fund {network}: faucet accepted for {address}");
                ExitCode::SUCCESS
            }
        }
        Err(funding::FundingError::RateLimited) => fail(
            json,
            "RateLimited",
            Some("faucet"),
            "the faucet is rate-limited; retry later",
            4,
        ),
        Err(funding::FundingError::FaucetRefused { address, detail }) => fail(
            json,
            "FaucetRefused",
            Some("faucet"),
            &format!("faucet refused {address}: {detail}"),
            4,
        ),
        Err(error) => fail(json, "FundingError", None, &error.to_string(), 4),
    }
}

async fn deploy_plan(
    json: bool,
    registry_path: &Path,
    project: &Path,
    network: &str,
    out: Option<&Path>,
) -> ExitCode {
    if network == "mainnet" {
        if let Some((kind, message)) = mainnet_refusal(registry_path) {
            return fail(json, &kind, Some("activation"), &message, 2);
        }
    }
    if demo_project(project) {
        return demo_refusal(json);
    }
    let stage = stage_gate(project);
    if network != "devnet" && stage.get("ok").and_then(Value::as_bool) != Some(true) {
        return fail(
            json,
            "StageGate",
            Some("stage"),
            &format!(
                "network {network} needs a current MVP or release stage record; run `rhobuilder stage check --stage mvp --record` after the evidence it binds to"
            ),
            5,
        );
    }
    let (profile, observed, checks) = match probe_checked(json, registry_path, network).await {
        Ok(value) => value,
        Err(code) => return code,
    };
    let (plan, contracts) = match app_plan(project) {
        Ok(value) => value,
        Err(error) => return fail(json, "AppPlanError", None, &error, 2),
    };
    let root_resolution = network_roots_report(
        registry_path,
        network,
        observed.genesis_block_hash.as_deref(),
    );
    if !root_resolution.conflicts.is_empty() {
        return fail(
            json,
            "RootConflict",
            Some("roots"),
            &root_resolution.conflicts.join("; "),
            3,
        );
    }
    let roots = root_resolution.roots;
    let values = app_values(&roots, true);
    let preview =
        match executor::preview_with_terms(&plan, registry_path, Some(&contracts), &values) {
            Ok(preview) => preview,
            Err(error) => return executor_error(json, error),
        };
    let plan_digest = digest_json(&json!(preview));
    let missing: Vec<String> = plan
        .dependencies
        .iter()
        .filter(|dependency| !roots.contains_key(*dependency))
        .cloned()
        .collect();
    if !missing.is_empty() {
        return fail(
            json,
            "MissingDependency",
            None,
            &format!(
                "the plan needs {} shared primitive(s) that are not registered for {network}: {}",
                missing.len(),
                missing.join(", ")
            ),
            3,
        );
    }
    let envelope = json!({
        "schema": rhobuilder_core::schema("deploy-plan"),
        "ok": true,
        "network": network,
        "app": plan.app,
        "identity": {"observed": observed, "checks": checks},
        "identityDigest": identity_digest(&profile, &observed),
        "planDigest": plan_digest,
        "confirmation": confirm_token(&profile, &observed, Some(&plan_digest)),
        "roots": roots,
        "missingDependencies": missing,
        "preview": preview,
        "execution": if network == "devnet" { "local" } else { "gated" },
        "stage": stage,
        "provenanceDigest": stage.get("provenanceDigest"),
    });
    if let Some(path) = out {
        let text = serde_json::to_string_pretty(&envelope).unwrap_or_else(|_| envelope.to_string());
        if let Err(error) = std::fs::write(path, format!("{text}\n")) {
            return fail(
                json,
                "PlanWrite",
                None,
                &format!("could not write {}: {error}", path.display()),
                2,
            );
        }
    }
    if json {
        return print_json(envelope);
    }
    println!(
        "deploy plan {network}: {} step(s) for {}",
        plan.steps.len(),
        plan.app
    );
    println!("  planDigest: {plan_digest}");
    if let Some(stage) = envelope.get("stage") {
        println!(
            "  stage: {} ({})",
            stage
                .get("stage")
                .and_then(Value::as_str)
                .unwrap_or("missing"),
            stage
                .get("status")
                .and_then(Value::as_str)
                .unwrap_or("missing")
        );
    }
    if let Some(token) = envelope.get("confirmation").and_then(Value::as_str) {
        println!("  confirmation: {token}");
    }
    if let Some(path) = out {
        println!("  plan file: {}", path.display());
    }
    ExitCode::SUCCESS
}

#[allow(clippy::too_many_arguments)]
async fn deploy_execute(
    json: bool,
    registry_path: &Path,
    project: &Path,
    network: &str,
    expected_plan: Option<&Path>,
    dry_run: bool,
    execute: bool,
    keys_path: Option<&Path>,
    wallet_path: Option<&Path>,
    password_stdin: bool,
    legacy_signing: bool,
    allow_live: bool,
    confirm: Option<&str>,
    op_cache: Option<&Path>,
) -> ExitCode {
    if dry_run == execute {
        return fail(
            json,
            "Usage",
            None,
            "deploy execute needs exactly one of --dry-run or --execute",
            2,
        );
    }
    if network == "mainnet" {
        if let Some((kind, message)) = mainnet_refusal(registry_path) {
            return fail(json, &kind, Some("activation"), &message, 2);
        }
    }
    if demo_project(project) {
        return demo_refusal(json);
    }
    let stage = stage_gate(project);
    if network != "devnet" && stage.get("ok").and_then(Value::as_bool) != Some(true) {
        return fail(
            json,
            "StageGate",
            Some("stage"),
            &format!(
                "network {network} needs a current MVP or release stage record; run `rhobuilder stage check --stage mvp --record` after the evidence it binds to"
            ),
            5,
        );
    }
    let (profile, observed, checks) = match probe_checked(json, registry_path, network).await {
        Ok(value) => value,
        Err(code) => return code,
    };
    if let Some(code) = legacy_refusal(json, network, legacy_signing) {
        return code;
    }
    let (plan, contracts) = match app_plan(project) {
        Ok(value) => value,
        Err(error) => return fail(json, "AppPlanError", None, &error, 2),
    };
    let root_resolution = network_roots_report(
        registry_path,
        network,
        observed.genesis_block_hash.as_deref(),
    );
    if !root_resolution.conflicts.is_empty() {
        return fail(
            json,
            "RootConflict",
            Some("roots"),
            &root_resolution.conflicts.join("; "),
            3,
        );
    }
    let roots = root_resolution.roots;
    let values = app_values(&roots, true);
    let preview =
        match executor::preview_with_terms(&plan, registry_path, Some(&contracts), &values) {
            Ok(preview) => preview,
            Err(error) => return executor_error(json, error),
        };
    let plan_digest = digest_json(&json!(preview));
    if let Some(path) = expected_plan {
        let expected: Value = match std::fs::read_to_string(path)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
        {
            Some(value) => value,
            None => return fail(json, "PlanError", Some("plan"), "plan file is not JSON", 2),
        };
        let recorded = expected
            .get("planDigest")
            .and_then(Value::as_str)
            .unwrap_or("");
        if recorded != plan_digest {
            return fail(
                json,
                "PlanDigestMismatch",
                Some("plan"),
                &format!("plan digest {recorded} does not match {plan_digest}"),
                5,
            );
        }
        if let Some(recorded_provenance) = expected.get("provenanceDigest").and_then(Value::as_str)
        {
            let current = stage.get("provenanceDigest").and_then(Value::as_str);
            if current != Some(recorded_provenance) {
                return fail(
                    json,
                    "State",
                    Some("plan"),
                    "the saved plan's provenance digest does not match the current project; re-plan",
                    2,
                );
            }
        }
    }
    if dry_run {
        let envelope = json!({
            "schema": rhobuilder_core::schema("deploy-execute"),
            "ok": true,
            "network": network,
            "app": plan.app,
            "status": "planned",
            "dryRun": true,
            "identity": {"observed": observed, "checks": checks},
            "identityDigest": identity_digest(&profile, &observed),
            "planDigest": plan_digest,
            "preview": preview,
            "stage": stage,
            "provenanceDigest": stage.get("provenanceDigest"),
        });
        if json {
            return print_json(envelope);
        }
        println!("deploy execute {network}: planned (no writes)");
        return ExitCode::SUCCESS;
    }
    let keys = if let Some(wallet_path) = wallet_path {
        if !password_stdin {
            return fail(
                json,
                "Usage",
                Some("password-stdin"),
                "--wallet needs --password-stdin",
                2,
            );
        }
        let wallet_path = match checked_keys_path(wallet_path, network) {
            Ok(path) => path,
            Err(error) => return fail(json, "UnsafeKeyPath", Some("wallet"), &error, 6),
        };
        let password = match read_password_stdin() {
            Ok(password) => password,
            Err(error) => return fail(json, "Usage", Some("password-stdin"), &error, 2),
        };
        let keys = match rhobuilder_chain::wallet::unlock(&wallet_path, &password) {
            Ok(keys) => keys,
            Err(error) => {
                let kind = match error {
                    rhobuilder_chain::wallet::WalletError::WrongPassword => "WrongPassword",
                    _ => "Wallet",
                };
                return fail(json, kind, Some("wallet"), &error.to_string(), 6);
            }
        };
        if let Err(error) = keystore::assert_safe_values(&keys, network) {
            return fail(json, "UnsafeKey", Some("wallet"), &error.to_string(), 6);
        }
        keys
    } else {
        let Some(keys_path) = keys_path else {
            return fail(
                json,
                "MissingKey",
                Some("keys"),
                "deploy execute needs --keys or --wallet",
                6,
            );
        };
        let keys_path = match checked_keys_path(keys_path, network) {
            Ok(path) => path,
            Err(error) => return fail(json, "UnsafeKeyPath", Some("keys"), &error, 6),
        };
        if let Err(error) = keystore::assert_safe_for(&keys_path, network) {
            return fail(json, "UnsafeKey", Some("keys"), &error.to_string(), 6);
        }
        match keystore::load(&keys_path) {
            Ok(keys) => keys,
            Err(error) => return fail(json, "Keystore", Some("keys"), &error.to_string(), 6),
        }
    };
    if network != "devnet" {
        if !allow_live {
            return fail(
                json,
                "LiveExecutionGated",
                None,
                "testnet deploy needs --allow-live",
                5,
            );
        }
        let expected = confirm_token(&profile, &observed, Some(&plan_digest));
        if confirm != Some(expected.as_str()) {
            return fail(
                json,
                "ConfirmationMismatch",
                Some("confirm"),
                &format!("pass --confirm '{expected}'"),
                5,
            );
        }
        if let Some(code) = campaign_or_fail(
            json,
            registry_path,
            network,
            &profile,
            &observed,
            std::slice::from_ref(&plan.app),
        ) {
            return code;
        }
    }
    if roots.is_empty() {
        return fail(
            json,
            "MissingDependency",
            Some("roots"),
            "no primitive roots are recorded for this network",
            3,
        );
    }
    let missing: Vec<String> = plan
        .dependencies
        .iter()
        .filter(|dependency| !roots.contains_key(*dependency))
        .cloned()
        .collect();
    if !missing.is_empty() {
        return fail(
            json,
            "MissingDependency",
            Some("roots"),
            &format!("missing primitive roots {missing:?}"),
            3,
        );
    }
    let node_url = profile.endpoint.clone().unwrap_or_default();
    let state_path = PathBuf::from(".ops")
        .join("state")
        .join(format!("{network}-{}.json", plan.app));
    let op_cache = op_cache
        .map(Path::to_path_buf)
        .unwrap_or_else(|| default_op_cache(network, &profile, Some(&plan.app)));
    let config = ExecutorConfig {
        network,
        network_id: observed.network_id.as_deref(),
        genesis_block_hash: observed.genesis_block_hash.as_deref(),
        legacy_signing,
        node_url: &node_url,
        shard: &profile.shard_id,
        registry_root: registry_path,
        terms_dir: Some(&contracts),
        key_name: "deployer",
        admin_names: ["admin1", "admin2", "admin3"],
        issuer_name: "issuer",
        reporter_names: ["reporter1", "reporter2", "reporter3"],
        roots: &roots,
        state_path: &state_path,
        op_cache: &op_cache,
        min_lock_blocks: 10,
        dry_run: false,
    };
    let executor = match Executor::new(&keys, config, &plan.phlo) {
        Ok(executor) => executor,
        Err(error) => return executor_error(json, error),
    };
    let report = match executor.execute(&plan).await {
        Ok(report) => report,
        Err(error) => return executor_error(json, error),
    };
    let manifest = json!({
        "schema": "rhobuilder.app-deploy/v1",
        "network": network,
        "app": &plan.app,
        "identityDigest": identity_digest(&profile, &observed),
        "planDigest": plan_digest,
        "report": &report,
    });
    let out = PathBuf::from("deployments").join(format!("{network}-{}.json", plan.app));
    if let Some(parent) = out.parent() {
        if let Err(error) = std::fs::create_dir_all(parent) {
            return fail(json, "Io", None, &error.to_string(), 2);
        }
    }
    let text = serde_json::to_string_pretty(&manifest).unwrap_or_default() + "\n";
    if let Err(error) = std::fs::write(&out, &text) {
        return fail(json, "Io", None, &error.to_string(), 2);
    }
    if let Err(error) = record_install_app(
        registry_path,
        network,
        &profile,
        &observed,
        &plan,
        &report,
        &out,
    ) {
        return fail(json, "Io", Some("install"), &error, 2);
    }
    let project_out = project
        .join("deployments")
        .join(format!("{network}-{}.json", plan.app));
    if let Some(parent) = project_out.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Err(error) = std::fs::write(&project_out, &text) {
        return fail(json, "Io", None, &error.to_string(), 2);
    }
    if json {
        return print_json(json!({
            "schema": rhobuilder_core::schema("deploy-execute"),
            "ok": true,
            "network": network,
            "app": plan.app,
            "status": report.status,
            "manifest": out.display().to_string(),
            "result": manifest,
        }));
    }
    println!(
        "deploy execute {network}: {} {}; wrote {}",
        plan.app,
        report.status,
        out.display()
    );
    ExitCode::SUCCESS
}

fn executor_error(json: bool, error: executor::ExecutorError) -> ExitCode {
    let (kind, code) = match &error {
        executor::ExecutorError::MissingKey(_) => ("MissingKey", 6),
        executor::ExecutorError::Gated(_) => ("LiveExecutionGated", 5),
        executor::ExecutorError::SigningIdentity(_) => ("SigningIdentity", 5),
        executor::ExecutorError::Chain(
            rcash_sdk::rcash_chain::ChainError::SigningShardMismatch { .. }
            | rcash_sdk::rcash_chain::ChainError::SigningNetworkMismatch { .. }
            | rcash_sdk::rcash_chain::ChainError::GenesisMismatch { .. },
        ) => ("IdentityMismatch", 5),
        executor::ExecutorError::Chain(
            rcash_sdk::rcash_chain::ChainError::CachedSigningDomainMismatch { .. },
        ) => ("OpCacheSchemeMismatch", 5),
        executor::ExecutorError::Chain(
            rcash_sdk::rcash_chain::ChainError::SigningDomainUnconfigured { .. },
        ) => ("SigningIdentity", 5),
        executor::ExecutorError::Chain(
            rcash_sdk::rcash_chain::ChainError::SigningDomainRefused { .. },
        ) => ("SigningDomainRefused", 4),
        executor::ExecutorError::Unresolved { .. } => ("UnresolvedPlaceholder", 2),
        executor::ExecutorError::TermTooLarge { .. } => ("TermTooLarge", 2),
        executor::ExecutorError::State(_) => ("State", 2),
        executor::ExecutorError::MissingPlan(_) => ("MissingPlan", 2),
        executor::ExecutorError::Io { .. } | executor::ExecutorError::Json { .. } => {
            ("InstallError", 2)
        }
        executor::ExecutorError::Chain(rcash_sdk::rcash_chain::ChainError::RateLimited {
            ..
        })
        | executor::ExecutorError::Chain(rcash_sdk::rcash_chain::ChainError::Unavailable {
            ..
        }) => ("NodeUnavailable", 4),
        executor::ExecutorError::Chain(_) => ("ChainError", 4),
        executor::ExecutorError::DeployFailed { .. }
        | executor::ExecutorError::NotFinalized { .. }
        | executor::ExecutorError::PartialRoot { .. }
        | executor::ExecutorError::Verification { .. } => ("InstallFailed", 1),
        executor::ExecutorError::NotRun { .. } => ("NotRun", 2),
        executor::ExecutorError::PreviousGenesis { .. } => ("PreviousGenesis", 3),
    };
    fail(json, kind, None, &error.to_string(), code)
}

fn formal_check(json: bool, project: &Path, strict: bool) -> ExitCode {
    let vendor = match rhobuilder_core::formal::check(project) {
        Ok(report) => report,
        Err(error) => return fail(json, "FormalVendor", None, &error.to_string(), 2),
    };
    let obligations = match rhobuilder_core::formal::obligations(project, strict) {
        Ok(report) => report,
        Err(error) => return fail(json, "FormalVendor", None, &error.to_string(), 2),
    };
    let vendor_ok = vendor.get("ok").and_then(Value::as_bool).unwrap_or(false);
    let obligations_ok = obligations
        .get("ok")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let ok = vendor_ok && obligations_ok;
    if json {
        if let Err(error) = emit_json(&json!({
            "schema": rhobuilder_core::schema("formal-check"),
            "ok": ok,
            "vendor": &vendor,
            "obligations": &obligations,
        })) {
            eprintln!("rhobuilder: cannot encode JSON: {error}");
            return ExitCode::from(1);
        }
    } else {
        println!(
            "formal check: {} (vendor {}, {} lean file(s), {} obligation(s))",
            if ok { "ok" } else { "failed" },
            if vendor_ok { "ok" } else { "mismatch" },
            obligations
                .get("leanFiles")
                .and_then(Value::as_u64)
                .unwrap_or(0),
            obligations
                .get("obligations")
                .and_then(Value::as_array)
                .map(|items| items.len())
                .unwrap_or(0)
        );
        for violation in obligations
            .get("violations")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            println!("  fail: {}", violation.as_str().unwrap_or("?"));
        }
        if !vendor_ok {
            println!(
                "  vendor mismatch: expected {} actual {}",
                vendor
                    .get("expected")
                    .and_then(Value::as_str)
                    .unwrap_or("missing"),
                vendor
                    .get("actual")
                    .and_then(Value::as_str)
                    .unwrap_or("unavailable"),
            );
            println!(
                "  next: run `rhobuilder formal sync --project {}` to regenerate the vendored manifest, then re-check.",
                project.display()
            );
        }
    }
    if ok {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(1)
    }
}

fn formal_sync(json: bool, project: &Path, source: &Path) -> ExitCode {
    let report = match rhobuilder_core::formal::sync(project, source) {
        Ok(report) => report,
        Err(error) => return fail(json, "FormalError", None, &error.to_string(), 2),
    };
    if json {
        return print_json(json!({
            "schema": rhobuilder_core::schema("formal-sync"),
            "ok": true,
            "report": report,
        }));
    }
    println!(
        "formal sync: {} files ({})",
        report.get("written").and_then(Value::as_u64).unwrap_or(0),
        report
            .get("treeSha256")
            .and_then(Value::as_str)
            .unwrap_or("?")
    );
    ExitCode::SUCCESS
}

#[allow(clippy::too_many_arguments)]
fn scaffold_new(
    json: bool,
    registry_path: &Path,
    templates: &Path,
    target: &Path,
    design_path: &Path,
    template_name: &str,
    plan_only: bool,
    apply_now: bool,
    force: bool,
    demo: bool,
) -> ExitCode {
    if plan_only && apply_now {
        return fail(
            json,
            "Usage",
            None,
            "--plan and --apply are mutually exclusive",
            2,
        );
    }
    let mut design = match rhobuilder_core::design::load(design_path) {
        Ok(design) => design,
        Err(error) => return fail(json, "DesignError", None, &error.to_string(), 2),
    };
    if demo {
        design.demo = Some(true);
        design.work_mode = Some("vibe".to_string());
    }
    let validation = design.validate();
    let registry = match rhobuilder_registry::Registry::load(registry_path) {
        Ok(registry) => registry,
        Err(error) => return fail(json, "RegistryError", None, &error.to_string(), 2),
    };
    let reuse = rhobuilder_registry::reuse::check(&design, &registry);
    let primitives: BTreeMap<String, rhobuilder_core::contracts::PrimitiveInfo> = registry
        .primitives
        .iter()
        .filter_map(|primitive| {
            primitive.component.as_ref().map(|component| {
                (primitive.id.clone(), {
                    let origin = registry_path
                        .join("install")
                        .join(&primitive.owner)
                        .join(&primitive.pinned_commit)
                        .join("ORIGIN.json");
                    let origin_sha256 = std::fs::read(&origin)
                        .ok()
                        .map(|bytes| rhobuilder_core::provenance::sha256(&bytes));
                    rhobuilder_core::contracts::PrimitiveInfo {
                        component: component.clone(),
                        owner: primitive.owner.clone(),
                        resolve_arity: if primitive.owner == "r-gen" { 2 } else { 3 },
                        pinned_commit: primitive.pinned_commit.clone(),
                        origin_sha256,
                    }
                })
            })
        })
        .collect();
    if !validation.ok || !reuse.ok {
        let envelope = json!({
            "schema": rhobuilder_core::schema("scaffold-refusal"),
            "ok": false,
            "verdict": &reuse.verdict,
            "validation": &validation,
            "reuse": &reuse,
        });
        if json {
            if let Err(error) = emit_json(&envelope) {
                eprintln!("rhobuilder: cannot encode JSON: {error}");
                return ExitCode::from(1);
            }
        } else {
            println!("scaffold refused: fix the design first");
            for check in validation
                .checks
                .iter()
                .filter(|check| check.status != "ok")
            {
                println!("  design {}: {}", check.id, check.detail);
            }
            for check in reuse.checks.iter().filter(|check| check.status != "ok") {
                println!("  reuse {}: {}", check.id, check.detail);
            }
            for conflict in &reuse.conflicts {
                println!(
                    "  conflict {} vs {}: {}",
                    conflict.component, conflict.primitive, conflict.detail
                );
            }
            for missing in &reuse.missing {
                println!("  missing primitive: {missing}");
            }
        }
        return ExitCode::from(2);
    }
    let Some(template) = rhobuilder_core::scaffold::Template::parse(template_name) else {
        return fail(json, "Usage", None, "template must be full or headless", 2);
    };
    let cwd = match std::env::current_dir() {
        Ok(cwd) => cwd,
        Err(error) => return fail(json, "Io", None, &error.to_string(), 2),
    };
    let normalized = match rhobuilder_core::scaffold::normalize_target(target) {
        Ok(path) => path,
        Err(error) => return fail(json, "OutsideWorkspace", None, &error.to_string(), 2),
    };
    let target_abs = if normalized.is_absolute() {
        normalized
    } else {
        cwd.join(normalized)
    };
    if !target_abs.starts_with(&cwd) && !force {
        return fail(
            json,
            "OutsideWorkspace",
            Some("target"),
            "target is outside the working directory; pass --force to allow it",
            2,
        );
    }
    let template_root = if templates.is_absolute() {
        templates.to_path_buf()
    } else {
        cwd.join(templates)
    };
    let reuse_value = match serde_json::to_value(&reuse) {
        Ok(value) => value,
        Err(error) => return fail(json, "Json", None, &error.to_string(), 2),
    };

    if apply_now {
        let written = match rhobuilder_core::scaffold::apply_with_primitives(
            &template_root,
            &design,
            template,
            &reuse_value,
            &target_abs,
            force,
            &primitives,
        ) {
            Ok(written) => written,
            Err(error) => {
                let code = match &error {
                    rhobuilder_core::scaffold::ScaffoldError::TargetNotEmpty(_) => 1,
                    _ => 2,
                };
                return fail(json, "ScaffoldError", None, &error.to_string(), code);
            }
        };
        if json {
            return print_json(json!({
                "schema": rhobuilder_core::schema("scaffold"),
                "ok": true,
                "target": target_abs.display().to_string(),
                "template": template.name(),
                "app": design.app.slug,
                "written": written,
            }));
        }
        println!(
            "scaffold: {} files written to {} ({})",
            written,
            target_abs.display(),
            template.name()
        );
        return ExitCode::SUCCESS;
    }

    let plan = match rhobuilder_core::scaffold::plan_with_primitives(
        &template_root,
        &design,
        template,
        &reuse_value,
        &target_abs,
        &primitives,
    ) {
        Ok(plan) => plan,
        Err(error) => return fail(json, "ScaffoldError", None, &error.to_string(), 2),
    };
    if json {
        return print_json(json!({
            "schema": rhobuilder_core::schema("scaffold-plan"),
            "ok": true,
            "plan": plan,
        }));
    }
    println!(
        "scaffold plan: {} files for {} at {} ({})",
        plan.files.len(),
        plan.app_slug,
        plan.target,
        plan.template
    );
    for path in plan.files.iter().take(40) {
        println!("  {path}");
    }
    if plan.files.len() > 40 {
        println!("  ... {} more", plan.files.len() - 40);
    }
    ExitCode::SUCCESS
}

fn read_design_source(
    source: &DesignSourceArgs,
) -> Result<(rhobuilder_core::design::Design, &'static str), String> {
    if source.stdin {
        use std::io::Read;
        const MAX_DESIGN_BYTES: u64 = 1_048_576;
        let mut text = String::new();
        std::io::stdin()
            .take(MAX_DESIGN_BYTES + 1)
            .read_to_string(&mut text)
            .map_err(|error| format!("cannot read design from stdin: {error}"))?;
        if text.trim().is_empty() {
            return Err("design stdin is empty".to_string());
        }
        if text.len() as u64 > MAX_DESIGN_BYTES {
            return Err(format!(
                "design stdin is larger than the {MAX_DESIGN_BYTES}-byte limit"
            ));
        }
        return rhobuilder_core::design::parse(&text)
            .map(|design| (design, "stdin"))
            .map_err(|error| error.to_string());
    }
    let path = source
        .path
        .as_ref()
        .ok_or_else(|| "a design --path or --stdin is required".to_string())?;
    rhobuilder_core::design::load(path)
        .map(|design| (design, "path"))
        .map_err(|error| error.to_string())
}

fn design_check(
    json: bool,
    registry_path: &Path,
    source: &DesignSourceArgs,
    strict: bool,
) -> ExitCode {
    let (design, source_name) = match read_design_source(source) {
        Ok(value) => value,
        Err(error) => return fail(json, "DesignError", None, &error, 2),
    };
    let validation = design.validate();
    let registry = match rhobuilder_registry::Registry::load(registry_path) {
        Ok(registry) => registry,
        Err(error) => return fail(json, "RegistryError", None, &error.to_string(), 2),
    };
    let reuse = rhobuilder_registry::reuse::check(&design, &registry);
    let warnings = validation.checks.iter().any(|check| check.status == "warn")
        || reuse.checks.iter().any(|check| check.status == "warn");
    let strict_failed = strict && warnings;
    let ok = validation.ok && reuse.ok && !strict_failed;
    let owed: Vec<String> = design
        .components
        .iter()
        .filter(|component| {
            !component.arms.is_empty()
                && matches!(
                    component.lean_status.as_deref(),
                    None | Some("owed") | Some("missing")
                )
        })
        .map(|component| component.id.clone())
        .collect();
    let envelope = json!({
        "schema": rhobuilder_core::schema("design-check"),
        "ok": ok,
        "strict": strict,
        "strictFailed": strict_failed,
        "verdict": &reuse.verdict,
        "app": {"name": &design.app.name, "slug": &design.app.slug},
        "validation": &validation,
        "reuse": &reuse,
        "owed": owed,
        "writes": false,
        "source": source_name,
    });
    if json {
        if let Err(error) = emit_json(&envelope) {
            eprintln!("rhobuilder: cannot encode JSON: {error}");
            return ExitCode::from(1);
        }
    } else {
        println!(
            "design {}: {}",
            design.app.slug,
            if ok { "pass" } else { "refuse" }
        );
        for check in &validation.checks {
            if check.status != "ok" {
                println!("  {} {}: {}", check.status, check.id, check.detail);
            }
        }
        for check in &reuse.checks {
            if check.status != "ok" {
                println!("  {} {}: {}", check.status, check.id, check.detail);
            }
        }
        for conflict in &reuse.conflicts {
            println!(
                "  conflict {} vs {}: {}",
                conflict.component, conflict.primitive, conflict.detail
            );
        }
    }
    if ok {
        ExitCode::SUCCESS
    } else if strict_failed && validation.ok && reuse.ok {
        ExitCode::from(1)
    } else {
        ExitCode::from(2)
    }
}

fn registry_list(
    json: bool,
    registry: &Path,
    network: Option<String>,
    owner: Option<String>,
    kind: Option<String>,
) -> ExitCode {
    let registry = match rhobuilder_registry::Registry::load(registry) {
        Ok(registry) => registry,
        Err(error) => return fail(json, "RegistryError", None, &error.to_string(), 2),
    };
    let all = registry.list(None, None, None);
    let known_networks: BTreeSet<String> = all
        .iter()
        .flat_map(|item| item.primitive.networks.keys().cloned())
        .collect();
    let known_owners: BTreeSet<String> = all
        .iter()
        .map(|item| item.primitive.owner.clone())
        .collect();
    let known_kinds: BTreeSet<String> =
        all.iter().map(|item| item.primitive.kind.clone()).collect();
    for (field, value, known) in [
        ("network", network.as_deref(), &known_networks),
        ("owner", owner.as_deref(), &known_owners),
        ("kind", kind.as_deref(), &known_kinds),
    ] {
        if let Some(value) = value {
            if !known.contains(value) {
                let options = known.iter().cloned().collect::<Vec<_>>().join(", ");
                return fail(
                    json,
                    "Usage",
                    Some(field),
                    &format!("unknown {field} {value}; known values: {options}"),
                    2,
                );
            }
        }
    }
    let items = registry.list(network.as_deref(), owner.as_deref(), kind.as_deref());
    if json {
        return print_json(json!({
            "schema": rhobuilder_core::schema("registry-list"),
            "ok": true,
            "count": items.len(),
            "items": items,
            "note": if items.is_empty() { Some("no primitives match this filter") } else { None },
        }));
    }
    if items.is_empty() {
        println!("registry list: no primitives match this filter");
        return ExitCode::SUCCESS;
    }
    println!("registry list: {} item(s)", items.len());
    for item in items {
        println!(
            "  {} ({}, {})",
            item.primitive.id, item.primitive.owner, item.primitive.kind
        );
    }
    ExitCode::SUCCESS
}

fn registry_get(json: bool, registry: &Path, id: &str) -> ExitCode {
    let registry = match rhobuilder_registry::Registry::load(registry) {
        Ok(registry) => registry,
        Err(error) => return fail(json, "RegistryError", None, &error.to_string(), 2),
    };
    let primitive = match registry.get(id) {
        Ok(primitive) => primitive,
        Err(error) => return fail(json, "UnknownPrimitive", Some("id"), &error.to_string(), 2),
    };
    if json {
        return print_json(json!({
            "schema": rhobuilder_core::schema("registry-get"),
            "ok": true,
            "primitive": primitive,
        }));
    }
    println!("{} ({}, {})", primitive.id, primitive.owner, primitive.kind);
    if let Some(component) = &primitive.component {
        println!("  component: {component}");
    }
    println!(
        "  source: {} @ {}",
        primitive.source, primitive.pinned_commit
    );
    println!("  arms: {}", primitive.arms.join(", "));
    for (network, entry) in &primitive.networks {
        println!("  {network}: {} {:?}", entry.verified, entry.uri);
    }
    ExitCode::SUCCESS
}

fn registry_graph(json: bool, registry: &Path, root: &str, depth: usize) -> ExitCode {
    let registry = match rhobuilder_registry::Registry::load(registry) {
        Ok(registry) => registry,
        Err(error) => return fail(json, "RegistryError", None, &error.to_string(), 2),
    };
    let view = match registry.graph(root, depth) {
        Ok(view) => view,
        Err(error) => return fail(json, "UnknownVertex", Some("root"), &error.to_string(), 2),
    };
    if json {
        return print_json(json!({
            "schema": rhobuilder_core::schema("registry-graph"),
            "ok": true,
            "graph": view,
        }));
    }
    println!(
        "graph {root} depth {depth}: {} vertices, {} edges",
        view.vertices.len(),
        view.edges.len()
    );
    for edge in view.edges {
        println!("  {} -{}-> {}", edge.from, edge.verb, edge.to);
    }
    ExitCode::SUCCESS
}

fn registry_drift(json: bool, registry: &Path, source_root: &Path, strict: bool) -> ExitCode {
    let report = match rhobuilder_registry::drift(registry, source_root) {
        Ok(report) => report,
        Err(error) => return fail(json, "RegistryError", None, &error.to_string(), 2),
    };
    if json {
        if let Err(error) = emit_json(&json!({
            "schema": rhobuilder_core::schema("registry-drift"),
            "ok": report.ok,
            "report": &report,
        })) {
            eprintln!("rhobuilder: cannot encode JSON: {error}");
            return ExitCode::from(1);
        }
    } else {
        println!(
            "registry drift: {} checked, {} ok, {} drift, {} pin-unavailable, {} skipped",
            report.summary.checked,
            report.summary.ok,
            report.summary.drift,
            report.summary.pin_unavailable,
            report.summary.skipped
        );
        for check in &report.checks {
            println!(
                "  {:16} {}/{}: {}",
                check.status,
                check.repo,
                check.id.as_deref().unwrap_or("-"),
                check.detail
            );
        }
        if !report.ok {
            println!(
                "  next: resolve the TBD pins or run from a checkout that contains the pinned repositories."
            );
        }
    }
    let _ = strict;
    if report.summary.drift > 0 {
        ExitCode::from(1)
    } else if report.summary.pin_unavailable > 0
        || report.summary.skipped > 0
        || report.summary.checked == 0
    {
        ExitCode::from(3)
    } else {
        ExitCode::SUCCESS
    }
}

async fn registry_verify(json: bool, registry_path: &Path, network: &str) -> ExitCode {
    let profile_path = registry_path
        .join("networks")
        .join(format!("{network}.json"));
    let profile = match rhobuilder_chain::load_profile(&profile_path) {
        Ok(profile) => profile,
        Err(error) => {
            return fail(
                json,
                "ProfileError",
                None,
                &format!("{}: {error}", profile_path.display()),
                2,
            )
        }
    };
    let observed = match rhobuilder_chain::probe(&profile).await {
        Ok(observed) => observed,
        Err(error) => {
            let (kind, code) = match &error {
                rhobuilder_chain::ProbeError::Gated { .. } => ("NetworkGated", 2),
                rhobuilder_chain::ProbeError::NoEndpoint { .. } => ("NoEndpoint", 2),
                rhobuilder_chain::ProbeError::Http(_) => ("NodeUnavailable", 4),
                rhobuilder_chain::ProbeError::BadResponse { .. } => ("BadResponse", 4),
                rhobuilder_chain::ProbeError::IdentityMismatch { .. } => ("IdentityMismatch", 2),
                rhobuilder_chain::ProbeError::SigningIdentity(_) => ("SigningIdentity", 5),
                rhobuilder_chain::ProbeError::Io(_) | rhobuilder_chain::ProbeError::Json(_) => {
                    ("ProfileError", 2)
                }
            };
            return fail(json, kind, None, &error.to_string(), code);
        }
    };
    let checks = rhobuilder_chain::compare(&profile, &observed);
    let identity_ok = rhobuilder_chain::first_failure(&checks).is_none();

    let registry = match rhobuilder_registry::Registry::load(registry_path) {
        Ok(registry) => registry,
        Err(error) => return fail(json, "RegistryError", None, &error.to_string(), 2),
    };
    let mut claims: BTreeMap<String, usize> = BTreeMap::new();
    let mut errors: Vec<String> = Vec::new();
    for primitive in &registry.primitives {
        let Some(entry) = primitive.networks.get(network) else {
            continue;
        };
        *claims.entry(entry.verified.clone()).or_insert(0) += 1;
        if entry.verified == "lookup" && (entry.root.is_none() || entry.uri.is_none()) {
            errors.push(format!(
                "{} claims verified=lookup without a root and uri",
                primitive.id
            ));
        }
        if entry.verified == "candidate" && entry.root.is_none() {
            errors.push(format!(
                "{} claims verified=candidate without a root",
                primitive.id
            ));
        }
    }
    let ok = identity_ok && errors.is_empty();
    let envelope = json!({
        "schema": rhobuilder_core::schema("registry-verify"),
        "ok": ok,
        "network": network,
        "identity": {"observed": observed, "checks": checks},
        "claims": claims,
        "errors": errors,
        "note": "identity plus manifest claims; a lookup is not a code-identity proof",
    });
    if json {
        if let Err(error) = emit_json(&envelope) {
            eprintln!("rhobuilder: cannot encode JSON: {error}");
            return ExitCode::from(1);
        }
        return if ok {
            ExitCode::SUCCESS
        } else {
            ExitCode::from(2)
        };
    }
    println!(
        "registry verify {network}: {}",
        if ok { "ok" } else { "failed" }
    );
    for (status, count) in claims {
        println!("  {status}: {count}");
    }
    for error in errors {
        println!("  error: {error}");
    }
    if ok {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(2)
    }
}

fn decoded(value: &Value) -> Value {
    RhoValue::decode(value)
        .map(|decoded| decoded.to_json())
        .unwrap_or_else(|_| value.clone())
}

#[allow(clippy::too_many_arguments)]
async fn chain_call(
    json: bool,
    registry: &Path,
    network: &str,
    keys_path: &Path,
    file: Option<&Path>,
    term_text: Option<&str>,
    execute: bool,
    legacy_signing: bool,
    allow_live: bool,
    confirm: Option<&str>,
) -> ExitCode {
    if !execute {
        return fail(json, "Usage", None, "chain call needs --execute", 2);
    }
    let (profile, observed, _) = match probe_checked(json, registry, network).await {
        Ok(value) => value,
        Err(code) => return code,
    };
    if let Some(code) = legacy_refusal(json, network, legacy_signing) {
        return code;
    }
    if network != "devnet" {
        if !allow_live {
            return fail(
                json,
                "LiveExecutionGated",
                None,
                "testnet call needs --allow-live",
                5,
            );
        }
        let expected = confirm_token(&profile, &observed, None);
        if confirm != Some(expected.as_str()) {
            return fail(
                json,
                "ConfirmationMismatch",
                Some("confirm"),
                &format!("pass --confirm '{expected}'"),
                5,
            );
        }
    }
    let source = match (file, term_text) {
        (Some(path), None) => match std::fs::read_to_string(path) {
            Ok(text) => text,
            Err(error) => return fail(json, "Io", Some("file"), &error.to_string(), 2),
        },
        (None, Some(text)) => text.to_string(),
        _ => {
            return fail(
                json,
                "Usage",
                None,
                "chain call needs exactly one of --file or --term",
                2,
            )
        }
    };
    let term = executor::minify(&source);
    if term.len() > executor::MAX_TERM_BYTES {
        return fail(json, "GateFailure", None, "term exceeds 64 KiB", 5);
    }
    let keys_path = match checked_keys_path(keys_path, network) {
        Ok(path) => path,
        Err(error) => return fail(json, "UnsafeKeyPath", Some("keys"), &error, 6),
    };
    let keys = match keystore::load(&keys_path) {
        Ok(keys) => keys,
        Err(error) => return fail(json, "Keystore", Some("keys"), &error.to_string(), 6),
    };
    if let Err(error) = keystore::assert_safe_for(&keys_path, network) {
        return fail(json, "UnsafeKey", Some("keys"), &error.to_string(), 6);
    }
    let key = match keys.key("deployer") {
        Ok(key) => key,
        Err(error) => return fail(json, "MissingKey", Some("keys"), &error.to_string(), 6),
    };
    let client = match rhobuilder_chain::signing_client(&profile, key, 8_000_000, 1, legacy_signing)
    {
        Ok(client) => client,
        Err(error) => return fail(json, "SigningIdentity", None, &error.to_string(), 5),
    };
    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let op = format!("call:{}:{nonce}", digest_text(&term));
    let cache = default_op_cache(network, &profile, Some("calls"));
    let outcome = match client.deploy_term_cached(&term, &op, &cache).await {
        Ok(outcome) => outcome,
        Err(error) => return fail(json, "ChainError", None, &error.to_string(), 4),
    };
    if !outcome.is_success() {
        return fail(
            json,
            "CallFailed",
            None,
            &format!("deploy ended {}", outcome.status.status_text()),
            1,
        );
    }
    if !outcome.finalized {
        return fail(json, "CallFailed", None, "deploy was not finalized", 1);
    }
    let result: Vec<Value> = outcome
        .status
        .deploy_result()
        .unwrap_or(&[])
        .iter()
        .map(decoded)
        .collect();
    let envelope = json!({
        "schema": rhobuilder_core::schema("chain-call"),
        "ok": true,
        "network": network,
        "deployId": outcome.deploy_id,
        "blockHash": outcome.block_hash(),
        "finalized": outcome.finalized,
        "status": outcome.status.status_text(),
        "result": result,
    });
    if json {
        print_json(envelope)
    } else {
        println!(
            "chain call {network}: {} ({} value(s))",
            outcome.status.status_text(),
            result.len()
        );
        ExitCode::SUCCESS
    }
}

async fn chain_deploy_status(
    json: bool,
    registry: &Path,
    network: &str,
    deploy_id: &str,
) -> ExitCode {
    let (profile, _, _) = match probe_checked(json, registry, network).await {
        Ok(value) => value,
        Err(code) => return code,
    };
    let endpoint = profile.endpoint.clone().unwrap_or_default();
    let url = format!(
        "{}/api/v1/deploy-status/{}",
        endpoint.trim_end_matches('/'),
        deploy_id
    );
    let client = match reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()
    {
        Ok(client) => client,
        Err(error) => return fail(json, "Http", None, &error.to_string(), 4),
    };
    let response = match client
        .get(&url)
        .header("accept", "application/json")
        .send()
        .await
    {
        Ok(response) => response,
        Err(error) => return fail(json, "NodeUnavailable", None, &error.to_string(), 4),
    };
    let status = response.status();
    let body = match response.text().await {
        Ok(body) => body,
        Err(error) => return fail(json, "NodeUnavailable", None, &error.to_string(), 4),
    };
    if !status.is_success() {
        return fail(
            json,
            "BadResponse",
            None,
            &format!("deploy-status returned {status}: {body}"),
            4,
        );
    }
    let value: Value = match serde_json::from_str(&body) {
        Ok(value) => value,
        Err(error) => return fail(json, "BadResponse", None, &error.to_string(), 4),
    };
    if json {
        print_json(json!({
            "schema": rhobuilder_core::schema("chain-deploy-status"),
            "ok": true,
            "network": network,
            "deployId": deploy_id,
            "status": value,
        }))
    } else {
        println!("{body}");
        ExitCode::SUCCESS
    }
}

fn review_check(id: &str, status: &str, detail: impl Into<String>) -> Value {
    json!({"id": id, "status": status, "detail": detail.into()})
}

fn recorded_profile(project: &Path, profile: &str) -> Value {
    let evidence = rhobuilder_core::project::recorded_evidence(project);
    let record = evidence
        .get("records")
        .and_then(Value::as_array)
        .and_then(|items| {
            items
                .iter()
                .find(|item| item.get("profile").and_then(Value::as_str) == Some(profile))
        })
        .cloned();
    match record {
        Some(record) => {
            let current = record.get("current").and_then(Value::as_bool) == Some(true);
            let status = record
                .get("status")
                .and_then(Value::as_str)
                .unwrap_or("not_run");
            json!({
                "found": true,
                "current": current,
                "status": if current { status } else { "stale" },
                "path": record.get("path"),
            })
        }
        None => json!({"found": false, "current": false, "status": "missing"}),
    }
}

fn review_checks(registry_path: &Path, project: &Path, scope: &str) -> Vec<Value> {
    let mut checks = Vec::new();
    let design = rhobuilder_core::design::load(&project.join("design.json"));
    match &design {
        Ok(design) => {
            let validation = design.validate();
            checks.push(review_check(
                "design",
                if validation.ok { "pass" } else { "fail" },
                format!("{} design check(s)", validation.checks.len()),
            ));
            checks.push(review_check(
                "acceptance",
                if design.acceptance.is_empty() {
                    "fail"
                } else {
                    "pass"
                },
                format!("{} acceptance criterion(s)", design.acceptance.len()),
            ));
        }
        Err(error) => {
            checks.push(review_check("design", "missing", error.to_string()));
            checks.push(review_check("acceptance", "missing", "no design"));
        }
    }
    match rhobuilder_registry::Registry::load(registry_path) {
        Ok(registry) => {
            if let Ok(design) = &design {
                let reuse = rhobuilder_registry::reuse::check(design, &registry);
                checks.push(review_check(
                    "reuse",
                    &reuse.verdict,
                    format!("{} reuse check(s)", reuse.checks.len()),
                ));
            } else {
                checks.push(review_check("reuse", "not_run", "no design"));
            }
        }
        Err(error) => checks.push(review_check("reuse", "not_run", error.to_string())),
    }
    let provenance = match rhobuilder_core::provenance::verify(project, false, None, false) {
        Ok(value) => value,
        Err(rhobuilder_core::provenance::ProvenanceError::Missing(_)) => {
            json!({"status": "missing"})
        }
        Err(error) => json!({"status": "not_run", "error": error.to_string()}),
    };
    checks.push(review_check(
        "provenance",
        provenance
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("not_run"),
        "provenance verify",
    ));
    let trace = match rhobuilder_core::trace::report(project, false) {
        Ok(value) => Some(value),
        Err(error) => {
            checks.push(review_check("trace", "not_run", error.to_string()));
            None
        }
    };
    if let Some(trace) = &trace {
        checks.push(review_check(
            "trace",
            trace
                .get("status")
                .and_then(Value::as_str)
                .unwrap_or("not_run"),
            format!(
                "{} of {} requirements covered",
                trace
                    .get("counts")
                    .and_then(|value| value.get("coveredRequirements"))
                    .and_then(Value::as_u64)
                    .unwrap_or(0),
                trace
                    .get("counts")
                    .and_then(|value| value.get("requirements"))
                    .and_then(Value::as_u64)
                    .unwrap_or(0)
            ),
        ));
        let tests_complete = trace
            .get("requirements")
            .and_then(Value::as_array)
            .is_some_and(|items| {
                !items.is_empty()
                    && items.iter().all(|item| {
                        item.get("tests")
                            .and_then(Value::as_array)
                            .is_some_and(|tests| !tests.is_empty())
                    })
            });
        checks.push(review_check(
            "trace.tests",
            if tests_complete {
                "complete"
            } else {
                "incomplete"
            },
            "every requirement names a test",
        ));
    } else {
        checks.push(review_check("trace.tests", "not_run", "no trace report"));
    }
    let static_gate = recorded_profile(project, "static");
    checks.push(review_check(
        "gates.static",
        static_gate
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("missing"),
        static_gate
            .get("path")
            .and_then(Value::as_str)
            .unwrap_or("run `rhobuilder check --record`"),
    ));
    let full_gate = recorded_profile(project, "full");
    checks.push(review_check(
        "gates.full",
        full_gate
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("missing"),
        full_gate
            .get("path")
            .and_then(Value::as_str)
            .unwrap_or("run `rhobuilder check --profile full --record`"),
    ));
    match rhobuilder_core::formal::obligations(project, false) {
        Ok(value) => {
            let status = if value.get("ok").and_then(Value::as_bool) != Some(true) {
                "fail"
            } else if value
                .get("obligations")
                .and_then(Value::as_array)
                .is_some_and(|items| {
                    items.iter().any(|item| {
                        matches!(
                            item.get("lean_status").and_then(Value::as_str),
                            Some("owed") | Some("missing")
                        )
                    })
                })
            {
                "owed"
            } else {
                "proved-model"
            };
            checks.push(review_check("formal", status, "model obligations"));
        }
        Err(error) => checks.push(review_check("formal", "not_run", error.to_string())),
    }
    match rhobuilder_core::formal::obligations(project, true) {
        Ok(value) => checks.push(review_check(
            "formal.strict",
            if value.get("ok").and_then(Value::as_bool) == Some(true) {
                "pass"
            } else {
                "fail"
            },
            "strict obligations",
        )),
        Err(error) => checks.push(review_check("formal.strict", "not_run", error.to_string())),
    }
    let status = rhobuilder_core::project::status(project);
    checks.push(review_check(
        "tests",
        status
            .get("tested")
            .and_then(|value| value.get("state"))
            .and_then(Value::as_str)
            .unwrap_or("not_run"),
        "recorded suite results",
    ));
    let stage = std::fs::read_to_string(project.join("evidence/stage.json"))
        .ok()
        .and_then(|text| serde_json::from_str::<Value>(&text).ok());
    checks.push(review_check(
        "stage",
        stage
            .as_ref()
            .and_then(|value| value.get("status"))
            .and_then(Value::as_str)
            .unwrap_or("missing"),
        "evidence/stage.json",
    ));
    let findings = std::fs::read_to_string(project.join("audit/registers/findings.yaml"))
        .ok()
        .and_then(|text| serde_json::from_str::<Value>(&text).ok())
        .and_then(|value| value.get("findings").cloned())
        .unwrap_or_else(|| json!([]));
    let open = findings.as_array().map_or(0, |items| {
        items
            .iter()
            .filter(|item| {
                !matches!(
                    item.get("status")
                        .or_else(|| item.get("disposition"))
                        .and_then(Value::as_str),
                    Some("closed" | "fixed" | "accepted")
                )
            })
            .count()
    });
    checks.push(review_check(
        "findings",
        if open == 0 { "pass" } else { "fail" },
        format!("{open} open finding(s) for scope {scope}"),
    ));
    checks
}

#[allow(clippy::too_many_arguments)]
fn review_record(
    json: bool,
    registry_path: &Path,
    project: &Path,
    scope: &str,
    author: &str,
    reviewer: &str,
    model: Option<&str>,
    out: Option<&Path>,
    strict: bool,
) -> ExitCode {
    if !project.is_dir() {
        return fail(
            json,
            "Io",
            Some("project"),
            &format!("{} is not a project directory", project.display()),
            2,
        );
    }
    let checks = review_checks(registry_path, project, scope);
    let document =
        match rhobuilder_core::review::record(project, scope, checks, author, reviewer, model) {
            Ok(document) => document,
            Err(error) => return fail(json, "ReviewError", None, &error.to_string(), 2),
        };
    let path = out.map_or_else(
        || project.join("evidence").join("review.json"),
        Path::to_path_buf,
    );
    if let Some(parent) = path.parent() {
        if let Err(error) = std::fs::create_dir_all(parent) {
            return fail(
                json,
                "ReviewError",
                Some("evidence"),
                &format!("cannot create {}: {error}", parent.display()),
                2,
            );
        }
    }
    let bytes = match serde_json::to_vec_pretty(&document) {
        Ok(bytes) => bytes,
        Err(error) => return fail(json, "ReviewError", None, &error.to_string(), 2),
    };
    if let Err(error) = std::fs::write(&path, bytes) {
        return fail(
            json,
            "ReviewError",
            Some("evidence"),
            &format!("cannot write {}: {error}", path.display()),
            2,
        );
    }
    let verdict = document
        .get("verdict")
        .and_then(Value::as_str)
        .unwrap_or("incomplete");
    let warnings = document
        .get("warnings")
        .and_then(Value::as_array)
        .map_or(0, Vec::len);
    let strict_failed = strict && (verdict != "pass" || warnings > 0);
    if json {
        let mut envelope = document;
        envelope["path"] = Value::String(path.display().to_string());
        if let Err(error) = emit_json(&envelope) {
            eprintln!("rhobuilder: cannot encode JSON: {error}");
            return ExitCode::from(1);
        }
    } else {
        println!("review {scope}: {verdict}");
        println!("  record: {}", path.display());
        if warnings > 0 {
            println!("  warning: {warnings} actor metadata warning(s)");
        }
    }
    if strict_failed {
        ExitCode::from(1)
    } else {
        ExitCode::SUCCESS
    }
}

fn review_verify(json: bool, project: &Path, strict: bool) -> ExitCode {
    let report = match rhobuilder_core::review::verify(project, strict) {
        Ok(report) => report,
        Err(rhobuilder_core::review::ReviewError::Missing(path)) => {
            return fail(
                json,
                "ReviewMissing",
                Some("project"),
                &format!("no review record at {path}; run `rhobuilder review record`"),
                2,
            )
        }
        Err(error) => return fail(json, "ReviewError", None, &error.to_string(), 2),
    };
    let ok = report.get("ok").and_then(Value::as_bool) == Some(true);
    if json {
        if let Err(error) = emit_json(&report) {
            eprintln!("rhobuilder: cannot encode JSON: {error}");
            return ExitCode::from(1);
        }
    } else {
        println!(
            "review: {}{}",
            report
                .get("verdict")
                .and_then(Value::as_str)
                .unwrap_or("incomplete"),
            if report.get("stale").and_then(Value::as_bool) == Some(true) {
                " (stale)"
            } else {
                ""
            }
        );
        for key in report
            .get("changed")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            if let Some(key) = key.as_str() {
                println!("  changed: {key}");
            }
        }
    }
    if ok {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(1)
    }
}

fn review_show(json: bool, project: &Path) -> ExitCode {
    match rhobuilder_core::review::show(project) {
        Ok(report) => {
            if json {
                print_json(report)
            } else {
                println!(
                    "review: {} ({})",
                    report
                        .get("verdict")
                        .and_then(Value::as_str)
                        .unwrap_or("incomplete"),
                    if report.get("stale").and_then(Value::as_bool) == Some(true) {
                        "stale"
                    } else {
                        "current"
                    }
                );
                ExitCode::SUCCESS
            }
        }
        Err(rhobuilder_core::review::ReviewError::Missing(path)) => fail(
            json,
            "ReviewMissing",
            Some("project"),
            &format!("no review record at {path}; run `rhobuilder review record`"),
            2,
        ),
        Err(error) => fail(json, "ReviewError", None, &error.to_string(), 2),
    }
}

fn review_scope_status(project: &Path, scope: &str) -> Value {
    match rhobuilder_core::review::verify(project, false) {
        Ok(report) => {
            let record = report.get("record").unwrap_or(&Value::Null);
            let recorded_scope = record.get("scope").and_then(Value::as_str).unwrap_or("");
            let verdict = record
                .get("verdict")
                .and_then(Value::as_str)
                .unwrap_or("incomplete");
            let status = if report.get("stale").and_then(Value::as_bool) == Some(true) {
                "stale"
            } else if recorded_scope != scope {
                "missing"
            } else {
                verdict
            };
            json!({"status": status, "detail": format!("review scope {scope}")})
        }
        Err(rhobuilder_core::review::ReviewError::Missing(_)) => {
            json!({"status": "missing", "detail": format!("no review record for {scope}")})
        }
        Err(error) => json!({"status": "not_run", "detail": error.to_string()}),
    }
}

fn stage_checks(
    registry_path: &Path,
    project: &Path,
    strict: bool,
    source_root: Option<&Path>,
) -> Vec<Value> {
    let mut checks = Vec::new();
    let design = rhobuilder_core::design::load(&project.join("design.json"));
    match &design {
        Ok(design) => {
            let validation = design.validate();
            checks.push(review_check(
                "design.valid",
                if validation.ok { "pass" } else { "fail" },
                "design validation",
            ));
            checks.push(review_check(
                "acceptance.present",
                if design.acceptance.is_empty() {
                    "fail"
                } else {
                    "pass"
                },
                format!("{} acceptance criterion(s)", design.acceptance.len()),
            ));
        }
        Err(error) => {
            checks.push(review_check("design.valid", "fail", error.to_string()));
            checks.push(review_check("acceptance.present", "missing", "no design"));
        }
    }
    match rhobuilder_registry::Registry::load(registry_path) {
        Ok(registry) => match &design {
            Ok(design) => {
                let reuse = rhobuilder_registry::reuse::check(design, &registry);
                checks.push(review_check(
                    "reuse.pass",
                    &reuse.verdict,
                    format!("{} reuse check(s)", reuse.checks.len()),
                ));
            }
            Err(_) => checks.push(review_check("reuse.pass", "not_run", "no design")),
        },
        Err(error) => checks.push(review_check("reuse.pass", "not_run", error.to_string())),
    }
    let provenance = rhobuilder_core::provenance::verify(project, false, None, false);
    let provenance_status = provenance
        .as_ref()
        .ok()
        .and_then(|value| value.get("status"))
        .and_then(Value::as_str)
        .unwrap_or("missing")
        .to_string();
    checks.push(review_check(
        "provenance.verified",
        &provenance_status,
        "provenance verify",
    ));
    let strict_source = if strict { source_root } else { None };
    let strict_provenance =
        rhobuilder_core::provenance::verify(project, true, strict_source, false);
    let strict_status = strict_provenance
        .as_ref()
        .ok()
        .and_then(|value| value.get("status"))
        .and_then(Value::as_str)
        .unwrap_or("not_checked")
        .to_string();
    checks.push(review_check(
        "provenance.strict",
        &strict_status,
        "strict external inputs",
    ));
    let demo_status = provenance
        .as_ref()
        .ok()
        .and_then(|value| value.get("demo"))
        .and_then(|value| value.get("status"))
        .and_then(Value::as_str)
        .unwrap_or("not_checked");
    checks.push(review_check(
        "demo.labeled",
        demo_status,
        "demo consistency",
    ));
    let trace = rhobuilder_core::trace::report(project, false);
    match &trace {
        Ok(report) => {
            let status = report
                .get("status")
                .and_then(Value::as_str)
                .unwrap_or("incomplete");
            checks.push(review_check(
                "trace.not_broken",
                if status == "broken" { "broken" } else { "pass" },
                format!("trace {status}"),
            ));
            checks.push(review_check("trace.complete", status, "trace coverage"));
            let tests_complete = report
                .get("requirements")
                .and_then(Value::as_array)
                .is_some_and(|items| {
                    !items.is_empty()
                        && items.iter().all(|item| {
                            item.get("tests")
                                .and_then(Value::as_array)
                                .is_some_and(|tests| !tests.is_empty())
                        })
                });
            checks.push(review_check(
                "trace.tests.complete",
                if tests_complete {
                    "complete"
                } else {
                    "incomplete"
                },
                "every requirement names a test",
            ));
        }
        Err(error) => {
            checks.push(review_check(
                "trace.not_broken",
                "not_run",
                error.to_string(),
            ));
            checks.push(review_check("trace.complete", "not_run", "no trace"));
            checks.push(review_check("trace.tests.complete", "not_run", "no trace"));
        }
    }
    for (id, profile) in [
        ("gates.static.recorded", "static"),
        ("gates.full.recorded", "full"),
    ] {
        let gate = recorded_profile(project, profile);
        checks.push(review_check(
            id,
            gate.get("status")
                .and_then(Value::as_str)
                .unwrap_or("missing"),
            gate.get("path")
                .and_then(Value::as_str)
                .unwrap_or("run `rhobuilder check --record`"),
        ));
    }
    match rhobuilder_core::formal::obligations(project, false) {
        Ok(value) => checks.push(review_check(
            "formal.obligations.current",
            if value.get("ok").and_then(Value::as_bool) == Some(true) {
                "pass"
            } else {
                "fail"
            },
            "model obligations",
        )),
        Err(error) => checks.push(review_check(
            "formal.obligations.current",
            "not_run",
            error.to_string(),
        )),
    }
    match rhobuilder_core::formal::obligations(project, true) {
        Ok(value) => checks.push(review_check(
            "formal.obligations.strict",
            if value.get("ok").and_then(Value::as_bool) == Some(true) {
                "pass"
            } else {
                "fail"
            },
            "strict obligations",
        )),
        Err(error) => checks.push(review_check(
            "formal.obligations.strict",
            "not_run",
            error.to_string(),
        )),
    }
    let status = rhobuilder_core::project::status(project);
    checks.push(review_check(
        "tests.recorded",
        status
            .get("tested")
            .and_then(|value| value.get("state"))
            .and_then(Value::as_str)
            .unwrap_or("not_run"),
        "recorded suite results",
    ));
    checks.push(review_check(
        "review.concept.current",
        review_scope_status(project, "concept")
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("missing"),
        "concept review",
    ));
    checks.push(review_check(
        "review.mvp.current",
        review_scope_status(project, "mvp")
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("missing"),
        "MVP review",
    ));
    checks.push(review_check(
        "review.release.current",
        review_scope_status(project, "release")
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("missing"),
        "release review",
    ));
    checks
}

fn stage_evidence_subject(project: &Path) -> Value {
    rhobuilder_core::review::subject(project).unwrap_or_else(|_| json!({}))
}

fn stage_check(
    json: bool,
    registry_path: &Path,
    project: &Path,
    stage_name: &str,
    record: bool,
    strict: bool,
    source_root: Option<&Path>,
) -> ExitCode {
    let Some(stage) = rhobuilder_core::stage::find(stage_name) else {
        return fail(
            json,
            "StageError",
            Some("stage"),
            &format!("unknown stage {stage_name}; expected concept, demo, mvp or release"),
            2,
        );
    };
    let checks = stage_checks(registry_path, project, strict, source_root);
    let report = rhobuilder_core::stage::evaluate(stage, checks, stage_evidence_subject(project));
    if record {
        let path = project.join("evidence").join("stage.json");
        if let Some(parent) = path.parent() {
            if let Err(error) = std::fs::create_dir_all(parent) {
                return fail(
                    json,
                    "StageError",
                    Some("evidence"),
                    &format!("cannot create {}: {error}", parent.display()),
                    2,
                );
            }
        }
        let bytes = match serde_json::to_vec_pretty(&report) {
            Ok(bytes) => bytes,
            Err(error) => return fail(json, "StageError", None, &error.to_string(), 2),
        };
        if let Err(error) = std::fs::write(&path, bytes) {
            return fail(
                json,
                "StageError",
                Some("evidence"),
                &format!("cannot write {}: {error}", path.display()),
                2,
            );
        }
    }
    let ok = report.get("ok").and_then(Value::as_bool) == Some(true);
    if json {
        if let Err(error) = emit_json(&report) {
            eprintln!("rhobuilder: cannot encode JSON: {error}");
            return ExitCode::from(1);
        }
    } else {
        println!(
            "stage {}: {}",
            stage.name,
            report
                .get("status")
                .and_then(Value::as_str)
                .unwrap_or("incomplete")
        );
        for key in ["missing", "incomplete", "failed"] {
            if let Some(items) = report.get(key).and_then(Value::as_array) {
                for item in items {
                    if let Some(id) = item.as_str() {
                        println!("  {key}: {id}");
                    }
                }
            }
        }
    }
    if ok {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(1)
    }
}

fn stage_gate(project: &Path) -> Value {
    let evidence = rhobuilder_core::stage::evidence(project).ok().flatten();
    let current_digest = rhobuilder_core::provenance::verify(project, false, None, false)
        .ok()
        .and_then(|value| {
            value
                .get("digest")
                .and_then(Value::as_str)
                .map(str::to_string)
        });
    let stage = evidence
        .as_ref()
        .and_then(|value| value.get("stage"))
        .and_then(Value::as_str)
        .unwrap_or("");
    let status = evidence
        .as_ref()
        .and_then(|value| value.get("status"))
        .and_then(Value::as_str)
        .unwrap_or("missing");
    let recorded_digest = evidence
        .as_ref()
        .and_then(|value| value.get("subject"))
        .and_then(|value| value.get("provenanceDigest"))
        .and_then(Value::as_str)
        .map(str::to_string);
    let current = current_digest.is_some() && recorded_digest == current_digest;
    let ok = status == "pass" && matches!(stage, "mvp" | "release") && current;
    json!({
        "stage": stage,
        "status": status,
        "ok": ok,
        "currentProvenance": current,
        "provenanceDigest": current_digest,
    })
}

fn trace(json: bool, project: &Path, strict: bool) -> ExitCode {
    if !project.is_dir() {
        return fail(
            json,
            "Io",
            Some("project"),
            &format!("{} is not a project directory", project.display()),
            2,
        );
    }
    let report = match rhobuilder_core::trace::report(project, strict) {
        Ok(report) => report,
        Err(error) => return fail(json, "TraceError", None, &error.to_string(), 2),
    };
    let status = report
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or("broken");
    if json {
        if let Err(error) = emit_json(&report) {
            eprintln!("rhobuilder: cannot encode JSON: {error}");
            return ExitCode::from(1);
        }
    } else {
        println!("trace: {status}");
        for key in ["unmappedRequirements", "unmappedArms"] {
            if let Some(items) = report.get(key).and_then(Value::as_array) {
                for item in items {
                    if let Some(id) = item.as_str() {
                        println!("  {key}: {id}");
                    }
                }
            }
        }
        if let Some(items) = report.get("danglingRefs").and_then(Value::as_array) {
            for item in items.iter().take(20) {
                println!(
                    "  dangling: {} {} ({})",
                    item.get("requirement")
                        .and_then(Value::as_str)
                        .unwrap_or("?"),
                    item.get("ref").and_then(Value::as_str).unwrap_or("?"),
                    item.get("detail").and_then(Value::as_str).unwrap_or(""),
                );
            }
        }
    }
    if status == "broken" || (strict && status != "complete") {
        ExitCode::from(1)
    } else {
        ExitCode::SUCCESS
    }
}

fn provenance_verify(
    json: bool,
    project: &Path,
    strict: bool,
    source_root: Option<&Path>,
    strict_baseline: bool,
) -> ExitCode {
    if !project.is_dir() {
        return fail(
            json,
            "Io",
            Some("project"),
            &format!("{} is not a project directory", project.display()),
            2,
        );
    }
    let report = match rhobuilder_core::provenance::verify(
        project,
        strict,
        source_root,
        strict_baseline,
    ) {
        Ok(report) => report,
        Err(rhobuilder_core::provenance::ProvenanceError::Missing(path)) => {
            return fail(
                json,
                "ProvenanceMissing",
                Some("project"),
                &format!(
                    "no provenance record at {path}; scaffold with `rhobuilder new` or record an adopted snapshot"
                ),
                2,
            )
        }
        Err(error) => return fail(json, "ProvenanceError", None, &error.to_string(), 2),
    };
    let ok = report.get("ok").and_then(Value::as_bool) == Some(true);
    if json {
        if let Err(error) = emit_json(&report) {
            eprintln!("rhobuilder: cannot encode JSON: {error}");
            return ExitCode::from(1);
        }
    } else {
        println!(
            "provenance: {}",
            report
                .get("status")
                .and_then(Value::as_str)
                .unwrap_or("unknown")
        );
        if let Some(files) = report.get("files") {
            for key in ["missing", "mismatch", "modified"] {
                if let Some(items) = files.get(key).and_then(Value::as_array) {
                    for item in items.iter().take(20) {
                        println!(
                            "  {key}: {}",
                            item.get("path")
                                .and_then(Value::as_str)
                                .unwrap_or("(subject)")
                        );
                    }
                }
            }
        }
        if let Some(external) = report.get("inputs") {
            if let Some(status) = external.get("status").and_then(Value::as_str) {
                println!("  external inputs: {status}");
            }
        }
    }
    if ok {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(1)
    }
}

fn provenance_record(json: bool, project: &Path, force: bool) -> ExitCode {
    if !project.is_dir() {
        return fail(
            json,
            "Io",
            Some("project"),
            &format!("{} is not a project directory", project.display()),
            2,
        );
    }
    let report = match rhobuilder_core::provenance::record(project, force) {
        Ok(report) => report,
        Err(rhobuilder_core::provenance::ProvenanceError::Exists(path)) => {
            return fail(
                json,
                "ProvenanceExists",
                Some("provenance"),
                &format!("{path} already exists; pass --force to replace it"),
                1,
            )
        }
        Err(error) => return fail(json, "ProvenanceError", None, &error.to_string(), 2),
    };
    if json {
        return print_json(report);
    }
    println!(
        "provenance record: {} files, origin {}, digest {}",
        report.get("files").and_then(Value::as_u64).unwrap_or(0),
        report
            .get("origin")
            .and_then(Value::as_str)
            .unwrap_or("unknown"),
        report.get("digest").and_then(Value::as_str).unwrap_or("?")
    );
    ExitCode::SUCCESS
}

fn project_status(json: bool, registry_path: &Path, project: &Path) -> ExitCode {
    if !project.is_dir() {
        return fail(
            json,
            "Io",
            Some("project"),
            &format!("{} is not a project directory", project.display()),
            2,
        );
    }
    let mut report = rhobuilder_core::project::status(project);
    if let Ok(design) = rhobuilder_core::design::load(&project.join("design.json")) {
        if let Ok(registry) = rhobuilder_registry::Registry::load(registry_path) {
            let reuse = rhobuilder_registry::reuse::check(&design, &registry);
            report["design"]["reuse"] = serde_json::to_value(&reuse).unwrap_or(Value::Null);
            if !reuse.ok {
                report["design"]["ok"] = json!(false);
                if let Some(badges) = report["badges"].as_array_mut() {
                    if !badges
                        .iter()
                        .any(|badge| badge.get("label").and_then(Value::as_str) == Some("Refused"))
                    {
                        badges.insert(
                            1,
                            json!({
                                "label": "Refused",
                                "state": "fail",
                                "detail": "the reuse gate refused this design",
                            }),
                        );
                    }
                }
            }
        }
    }
    if json {
        if let Err(error) = emit_json(&report) {
            eprintln!("rhobuilder: cannot encode JSON: {error}");
            return ExitCode::from(1);
        }
        return ExitCode::SUCCESS;
    }
    println!(
        "project {}: {}",
        report["project"]["slug"].as_str().unwrap_or("?"),
        report["design"]["ok"]
            .as_bool()
            .map_or("design not checked", |ok| if ok {
                "design ok"
            } else {
                "design refused"
            })
    );
    if let Some(badges) = report["badges"].as_array() {
        for badge in badges {
            println!(
                "  {:16} {:8} {}",
                badge["label"].as_str().unwrap_or("?"),
                badge["state"].as_str().unwrap_or("?"),
                badge["detail"].as_str().unwrap_or("")
            );
        }
    }
    ExitCode::SUCCESS
}

fn check_project(
    json: bool,
    project: &Path,
    profile: &str,
    record: bool,
    out: Option<&Path>,
    include_output: bool,
) -> ExitCode {
    let report = match rhobuilder_gates::check(project, profile) {
        Ok(report) => report,
        Err(error) => return fail(json, "GateError", None, &error.to_string(), 2),
    };
    let failed = report.gates.iter().any(|gate| gate.status == "fail");
    let not_run = !report.ok && !failed;
    let mut evidence_summary: Option<Value> = None;
    let mut evidence_code = 0;
    if record {
        let provenance = match rhobuilder_core::provenance::verify(project, false, None, false) {
            Ok(value) => value,
            Err(rhobuilder_core::provenance::ProvenanceError::Missing(_)) => {
                json!({"ok": false, "status": "missing", "digest": Value::Null})
            }
            Err(error) => json!({"ok": false, "status": "not_run", "error": error.to_string()}),
        };
        let subject =
            rhobuilder_core::provenance::subject_hashes(project).unwrap_or_else(|_| json!({}));
        let trace = json!({
            "schema": "rhobuilder.trace/v1",
            "ok": false,
            "status": "not_checked",
            "note": "traceability is added in a later slice",
        });
        let evidence =
            rhobuilder_gates::evidence(&report, &provenance, subject, trace, include_output);
        let path = out.map_or_else(
            || {
                project
                    .join("evidence")
                    .join("checks")
                    .join(format!("{profile}.json"))
            },
            Path::to_path_buf,
        );
        if let Some(parent) = path.parent() {
            if let Err(error) = std::fs::create_dir_all(parent) {
                return fail(
                    json,
                    "EvidenceWrite",
                    Some("evidence"),
                    &format!("cannot create {}: {error}", parent.display()),
                    2,
                );
            }
        }
        let bytes = match serde_json::to_vec_pretty(&evidence) {
            Ok(bytes) => bytes,
            Err(error) => return fail(json, "EvidenceWrite", None, &error.to_string(), 2),
        };
        if let Err(error) = std::fs::write(&path, bytes) {
            return fail(
                json,
                "EvidenceWrite",
                Some("evidence"),
                &format!("cannot write {}: {error}", path.display()),
                2,
            );
        }
        evidence_code = match evidence.get("status").and_then(Value::as_str) {
            Some("fail") | Some("mismatch") | Some("broken") => 1,
            Some("not_run") => 2,
            _ => 0,
        };
        evidence_summary = Some(json!({
            "path": path.display().to_string(),
            "status": evidence.get("status"),
            "ok": evidence.get("ok"),
            "digest": evidence.get("digest"),
        }));
    }
    if json {
        let mut envelope = json!(report);
        if not_run {
            let (status, hint) = error_copy("GateNotRun");
            envelope["kind"] = json!("not_run");
            let mut error = json!({
                "type": "GateNotRun",
                "message": "one or more gates did not run; not_run is not a pass",
                "status": status,
            });
            if let Some(hint) = hint {
                error["hint"] = Value::String(hint.to_string());
            }
            envelope["error"] = error;
        }
        if let Some(evidence) = &evidence_summary {
            envelope["evidence"] = evidence.clone();
        }
        if let Err(error) = emit_json(&envelope) {
            eprintln!("rhobuilder: cannot encode JSON: {error}");
            return ExitCode::from(1);
        }
    } else {
        println!(
            "check {profile}: {}",
            if report.ok {
                "ok"
            } else if failed {
                "failed"
            } else {
                "not_run"
            }
        );
        for gate in &report.gates {
            println!("  {:16} {}", gate.name, gate.status);
            if gate.status != "pass" && !gate.output.is_empty() {
                for line in gate.output.lines().take(20) {
                    println!("    {line}");
                }
            }
        }
        if let Some(evidence) = &evidence_summary {
            println!(
                "  evidence         {} ({})",
                evidence.get("path").and_then(Value::as_str).unwrap_or("?"),
                evidence
                    .get("status")
                    .and_then(Value::as_str)
                    .unwrap_or("?")
            );
        }
        if not_run {
            if let (_, Some(hint)) = error_copy("GateNotRun") {
                println!("  next: {hint}");
            }
        }
    }
    if failed {
        ExitCode::from(1)
    } else if !report.ok {
        ExitCode::from(2)
    } else if evidence_code != 0 {
        ExitCode::from(evidence_code)
    } else {
        ExitCode::SUCCESS
    }
}

async fn chain_status(json: bool, registry: &Path, network: &str) -> ExitCode {
    let (_, observed, checks) = match probe_checked(json, registry, network).await {
        Ok(value) => value,
        Err(code) => return code,
    };
    if json {
        return print_json(json!({
            "schema": rhobuilder_core::schema("chain-status"),
            "ok": true,
            "network": network,
            "status": observed.status.clone(),
            "observed": observed,
            "checks": checks,
        }));
    }
    println!(
        "{}",
        serde_json::to_string_pretty(&observed.status).unwrap_or_default()
    );
    ExitCode::SUCCESS
}

async fn chain_probe(json: bool, registry: &Path, network: &str) -> ExitCode {
    let path = registry.join("networks").join(format!("{network}.json"));
    let profile = match rhobuilder_chain::load_profile(&path) {
        Ok(profile) => profile,
        Err(error) => {
            return fail(
                json,
                "ProfileError",
                None,
                &format!("{}: {error}", path.display()),
                2,
            )
        }
    };
    let observed = match rhobuilder_chain::probe(&profile).await {
        Ok(observed) => observed,
        Err(error) => {
            let (kind, code) = match &error {
                rhobuilder_chain::ProbeError::Gated { .. } => ("NetworkGated", 2),
                rhobuilder_chain::ProbeError::NoEndpoint { .. } => ("NoEndpoint", 2),
                rhobuilder_chain::ProbeError::Http(_) => ("NodeUnavailable", 4),
                rhobuilder_chain::ProbeError::BadResponse { .. } => ("BadResponse", 4),
                rhobuilder_chain::ProbeError::IdentityMismatch { .. } => ("IdentityMismatch", 2),
                rhobuilder_chain::ProbeError::SigningIdentity(_) => ("SigningIdentity", 5),
                rhobuilder_chain::ProbeError::Io(_) | rhobuilder_chain::ProbeError::Json(_) => {
                    ("ProfileError", 2)
                }
            };
            return fail(json, kind, None, &error.to_string(), code);
        }
    };
    let checks = rhobuilder_chain::compare(&profile, &observed);
    if let Some(failure) = rhobuilder_chain::first_failure(&checks) {
        let envelope = json!({
            "schema": rhobuilder_core::schema("chain-probe"),
            "ok": false,
            "kind": "error",
            "network": network,
            "observed": observed,
            "checks": checks,
            "error": {
                "type": "IdentityMismatch",
                "field": failure.name,
                "message": failure.detail,
            },
        });
        if json {
            if let Err(error) = emit_json(&envelope) {
                eprintln!("rhobuilder: cannot encode JSON: {error}");
                return ExitCode::from(1);
            }
        } else {
            eprintln!(
                "chain probe {network}: identity mismatch at {}: {}",
                failure.name, failure.detail
            );
        }
        return ExitCode::from(2);
    }

    if json {
        return print_json(json!({
            "schema": rhobuilder_core::schema("chain-probe"),
            "ok": true,
            "network": network,
            "observed": observed,
            "checks": checks,
        }));
    }
    println!("chain probe: {network} ok");
    if let Some(id) = &observed.network_id {
        println!("  networkId: {id}");
    }
    if let Some(shard) = &observed.shard_id {
        println!("  shardId: {shard}");
    }
    if let Some(genesis) = &observed.genesis_block_hash {
        println!("  genesisBlockHash: {genesis}");
    }
    if let Some(height) = observed.height {
        println!("  height: {height}");
    }
    for check in checks {
        println!("  {:4} {} {}", check.status, check.name, check.detail);
    }
    ExitCode::SUCCESS
}

fn error_copy(kind: &str) -> (&'static str, Option<&'static str>) {
    match kind {
        "Usage" | "OutsideWorkspace" => ("usage", Some("Check the command arguments and try again.")),
        "ProfileError" => (
            "profile_error",
            Some("The network profile could not be read. Fix registry/networks and retry."),
        ),
        "NoEndpoint" => (
            "no_endpoint",
            Some("The network profile has no endpoint to probe. Add its endpoint before planning."),
        ),
        "IdentityMismatch" | "NetworkGated" => (
            "identity_mismatch",
            Some("The node is not the network this plan or profile expects. Re-probe before planning."),
        ),
        "SigningIdentity" => (
            "signing_identity",
            Some("The profile needs a non-empty shardId and a valid 64-hex genesisBlockHash before signing."),
        ),
        "LegacySigningRefused" => (
            "legacy_signing",
            Some("--legacy-signing is devnet-only; a live network must sign the D-1 genesis-bound preimage."),
        ),
        "OpCacheSchemeMismatch" => (
            "op_cache_scheme",
            Some("Delete the named operation-cache entry or use a fresh cache; never replay signed bytes from another scheme or genesis."),
        ),
        "SigningDomainRefused" => (
            "signing_domain",
            Some("The node refused the signature domain. Check that both client and node use D-1 for this genesis."),
        ),
        "LiveExecutionGated" | "ConfirmationMismatch" => (
            "gated",
            Some("A live action needs explicit approval, a funded key and the printed confirmation token."),
        ),
        "UnsafeKey" | "UnsafeKeyPath" | "Keystore" => (
            "unsafe_key",
            Some("Use a mode-0600 key file under the project or installation; never paste a key into chat."),
        ),
        "MissingKey" => (
            "missing_key",
            Some("The key file lacks a role this deploy needs. Add the named role; this is not a permissions failure."),
        ),
        "State" => (
            "stale_state",
            Some("The recorded state does not match this plan. Re-plan from scratch and do not reuse a stale state file."),
        ),
        "MissingPlan" => (
            "missing_plan",
            Some("Run `deploy plan --out <file>` and pass that saved file to `deploy execute --plan`."),
        ),
        "PlanWrite" => (
            "plan_write",
            Some("Choose a writable path for the saved plan, then retry `deploy plan --out`."),
        ),
        "ProvenanceMissing" => (
            "missing_provenance",
            Some("Scaffold with `rhobuilder new`, or record an adopted snapshot with `rhobuilder provenance record --force`."),
        ),
        "ProvenanceError" | "ProvenanceExists" | "EvidenceWrite" => (
            "provenance_error",
            Some("Fix the named project file or path, then re-run `rhobuilder provenance verify` or `rhobuilder check --record`."),
        ),
        "TraceError" => (
            "trace_error",
            Some("Fix design.json or the flow manifest, then re-run `rhobuilder trace`."),
        ),
        "ReviewMissing" => (
            "missing_review",
            Some("Run `rhobuilder review record` after the evidence it should bind to."),
        ),
        "ReviewError" => (
            "review_error",
            Some("Fix the project evidence or the review path, then re-run `rhobuilder review`."),
        ),
        "StageGate" => (
            "stage_gate",
            Some("Run `rhobuilder stage check --stage mvp --record` after the evidence it binds to; a non-demo testnet/mainnet deploy needs a current pass."),
        ),
        "StageError" => (
            "stage_error",
            Some("Fix the project evidence or the stage name, then re-run `rhobuilder stage check`."),
        ),
        "WrongPassword" => (
            "wrong_password",
            Some("The wallet password is wrong. It is never stored; re-enter it in the studio."),
        ),
        "WeakPassword" => (
            "weak_password",
            Some("Use a wallet password of at least 8 characters."),
        ),
        "WalletExists" => (
            "wallet_exists",
            Some("A wallet already exists at that path; import with --force to replace it."),
        ),
        "WalletMissing" => (
            "wallet_missing",
            Some("Create or import a wallet in the studio setup dialog, then retry."),
        ),
        "NoFaucet" => (
            "no_faucet",
            Some("This network has no public faucet. Fund the address by transfer instead."),
        ),
        "InvalidAddress" => (
            "invalid_address",
            Some("Pass a 0x-prefixed 40-hex Ethereum address or a valid REV address; never paste a private key."),
        ),
        "DevnetAddressOnly" => (
            "devnet_address_only",
            Some("Devnet funding needs the unlocked deploy wallet; the address-only faucet is for testnet."),
        ),
        "FundingTimeout" => (
            "funding_timeout",
            Some("The faucet accepted the request but the balance did not appear in time. Retry or check the address later."),
        ),
        "RateLimited" => (
            "rate_limited",
            Some("Wait for the cooldown, then retry; do not loop the faucet."),
        ),
        "FaucetRefused" => (
            "faucet_refused",
            Some("The faucet refused this address. Check the network and the faucet message, then retry."),
        ),
        "NodeDegraded" => (
            "node_degraded",
            Some("The local devnet is degraded. Restore it with the devnet setup action, then retry."),
        ),
        "Wallet" => (
            "wallet",
            Some("The wallet file or password could not be used; re-enter it in the studio."),
        ),
        "RootConflict" => (
            "root_conflict",
            Some("The client release and the install manifest name different roots. Stop and reconcile before deploying."),
        ),
        "CampaignMissing" | "CampaignIdentityMismatch" | "CampaignExpired" | "CampaignScope"
        | "CampaignPinMismatch" => (
            "campaign",
            Some("A live write needs an approved campaign for this identity and window, with resolved pins and apps in scope."),
        ),
        "MainnetRefused" | "PrematureActivation" => (
            "mainnet_refused",
            Some("Mainnet has no live network. Run `rhobuilder registry activation --network mainnet` to see the unmet prerequisites."),
        ),
        "MissingDependency" | "UnresolvedPlaceholder" | "InstallError" | "InstallFailed" => (
            "missing_dependency",
            Some("Install or verify the shared primitives that this app reuses before deploying it."),
        ),
        "PartialRoot" | "Verification" => (
            "partial_root",
            Some("Stop and reconcile the existing root; do not redeploy a commodity primitive."),
        ),
        "NodeUnavailable" | "BadResponse" | "Http" | "NotRun" => (
            "node_unavailable",
            Some("The node is unreachable, unhealthy or rate-limited. Check the devnet/testnet status; not_run is not a pass."),
        ),
        "PreviousGenesis" => (
            "previous_genesis",
            Some("This root was verified on an earlier genesis. Re-verify against the current genesis or drop the stale manifest."),
        ),
        "CallFailed" => (
            "call_failed",
            Some("The node processed the deploy but the Rholang call failed. Read the message and fix the term or its inputs."),
        ),
        "FundingError" => (
            "funding_error",
            Some("The faucet or funding source refused. Check the address, network and rate limit, then retry."),
        ),
        "TermTooLarge" => (
            "term_too_large",
            Some("Shrink the generated term below the 64 KiB deploy cap: split the contract or move static data out of the term."),
        ),
        "GateFailure" | "GateError" | "FormalError" => (
            "gate_failure",
            Some("A generated-project gate failed. Open the gate output before continuing."),
        ),
        "GateNotRun" => (
            "not_run",
            Some("Install the missing runtime (Lean/lake, Docker or a healthy devnet) and re-run the check; not_run is not a pass."),
        ),
        "FormalVendor" => (
            "formal_vendor",
            Some("Run `rhobuilder formal sync --project <path>` to write the vendored Lean manifest, then re-check."),
        ),
        "DemoProject" => (
            "demo",
            Some("This project is labelled demo. Complete SysDev/End-to-end verification and remove the demo marker before deploy."),
        ),
        "DesignError" | "RegistryError" | "InstallPlanError" | "Io" | "Json" | "ScaffoldError"
        | "ChainError" | "PlanError" | "AppPlanError" | "UnknownPrimitive" | "UnknownVertex" => (
            "setup",
            Some("Fix the local design, registry, project or install input before retrying."),
        ),
        _ => (
            "error",
            Some("The command failed; open the error detail and retry after fixing the cause."),
        ),
    }
}

fn fail(json: bool, kind: &str, field: Option<&str>, message: &str, code: u8) -> ExitCode {
    if json {
        let (status, hint) = error_copy(kind);
        let mut error = json!({"type": kind, "message": message, "status": status});
        if let Some(hint) = hint {
            error["hint"] = Value::String(hint.to_string());
        }
        if let Some(field) = field {
            error["field"] = Value::String(field.to_string());
        }
        let envelope = json!({
            "schema": rhobuilder_core::schema("error"),
            "ok": false,
            "kind": "error",
            "error": error,
        });
        if let Err(error) = emit_json(&envelope) {
            eprintln!("rhobuilder: cannot encode JSON: {error}");
            return ExitCode::from(1);
        }
    } else {
        eprintln!("rhobuilder: {message}");
        if let (_, Some(hint)) = error_copy(kind) {
            eprintln!("  next: {hint}");
        }
    }
    ExitCode::from(code)
}

fn emit_json(value: &Value) -> Result<(), serde_json::Error> {
    let text = serde_json::to_string_pretty(value)?;
    println!("{text}");
    Ok(())
}

fn print_json(value: Value) -> ExitCode {
    match emit_json(&value) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("rhobuilder: cannot encode JSON: {error}");
            ExitCode::from(1)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The endpoint tests mutate process-wide environment variables; serialize them so
    /// the read and write cases cannot observe each other's settings.
    static ENV_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

    fn write_registry_fixture(dir: &Path, profile: &Value, release: &Value, install: &Value) {
        let networks = dir.join("networks");
        let installs = dir.join("install");
        std::fs::create_dir_all(&networks).expect("network registry");
        std::fs::create_dir_all(&installs).expect("install registry");
        std::fs::write(networks.join("testnet.json"), profile.to_string()).expect("profile");
        std::fs::write(networks.join("testnet.release.json"), release.to_string())
            .expect("release");
        std::fs::write(installs.join("testnet.json"), install.to_string()).expect("install");
    }

    #[test]
    fn testnet_roots_are_scoped_to_the_published_genesis() {
        let dir = tempfile::tempdir().expect("temporary registry");
        let genesis = "2".repeat(64);
        let profile = json!({
            "networkId": "active", "shardId": "/testnet",
            "genesisBlockHash": genesis, "endpoint": "https://example.test",
            "roots": {"r-cash": {"committedManifest": "rho:id:old", "verified": false}}
        });
        let mut release = profile.clone();
        release["schema"] = json!("rholo.client-release/v1");
        release["roots"] = json!({
            "r-gen": {"uri": "rho:id:current", "evidence": "https://example.test/witness"},
            "r-share": {"uri": "rho:id:no-evidence"}
        });
        let install = json!({
            "schema": "rhobuilder.install-manifest/v1", "network": "testnet",
            "networkId": "active", "shardId": "/testnet", "genesisBlockHash": genesis,
            "apps": {}
        });
        write_registry_fixture(dir.path(), &profile, &release, &install);
        let report = network_roots_report(dir.path(), "testnet", Some(&genesis));
        assert_eq!(
            report.roots,
            BTreeMap::from([("r-gen".to_owned(), "rho:id:current".to_owned())])
        );
        assert!(report.conflicts.is_empty());
        assert!(report.previous_genesis.is_empty());

        let other = "1".repeat(64);
        let report = network_roots_report(dir.path(), "testnet", Some(&other));
        assert!(report.roots.is_empty());
        assert!(!report.previous_genesis.is_empty());
    }

    #[test]
    fn verified_install_roots_need_finalized_evidence_from_the_current_genesis() {
        let dir = tempfile::tempdir().expect("temporary registry");
        let genesis = "3".repeat(64);
        let profile = json!({
            "networkId": "active", "shardId": "/testnet",
            "genesisBlockHash": genesis, "endpoint": "https://example.test"
        });
        let mut release = profile.clone();
        release["schema"] = json!("rholo.client-release/v1");
        release["roots"] = json!({});
        let install = json!({
            "schema": "rhobuilder.install-manifest/v1", "network": "testnet",
            "networkId": "active", "shardId": "/testnet", "genesisBlockHash": genesis,
            "apps": {
                "r-cash": {
                    "root": "rho:id:verified", "status": "verified", "verified": true,
                    "evidence": {"finalized": true, "genesisBlockHash": genesis, "deployId": "abc"}
                },
                "r-gen": {
                    "root": "rho:id:unfinalized", "status": "verified", "verified": true,
                    "evidence": {"finalized": false, "genesisBlockHash": genesis, "deployId": "def"}
                }
            }
        });
        write_registry_fixture(dir.path(), &profile, &release, &install);
        let report = network_roots_report(dir.path(), "testnet", Some(&genesis));
        assert_eq!(
            report.roots,
            BTreeMap::from([("r-cash".to_owned(), "rho:id:verified".to_owned())])
        );

        let other = "4".repeat(64);
        let report = network_roots_report(dir.path(), "testnet", Some(&other));
        assert!(report.roots.is_empty());
        assert!(!report.previous_genesis.is_empty());
    }

    #[test]
    fn a_release_install_root_conflict_is_reported() {
        let dir = tempfile::tempdir().expect("temporary registry");
        let genesis = "5".repeat(64);
        let profile = json!({
            "networkId": "active", "shardId": "/testnet",
            "genesisBlockHash": genesis, "endpoint": "https://example.test"
        });
        let mut release = profile.clone();
        release["schema"] = json!("rholo.client-release/v1");
        release["roots"] = json!({
            "r-gen": {"uri": "rho:id:release", "evidence": "https://example.test/witness"}
        });
        let install = json!({
            "schema": "rhobuilder.install-manifest/v1", "network": "testnet",
            "networkId": "active", "shardId": "/testnet", "genesisBlockHash": genesis,
            "apps": {
                "r-gen": {
                    "root": "rho:id:install", "status": "verified", "verified": true,
                    "evidence": {"finalized": true, "genesisBlockHash": genesis, "deployId": "abc"}
                }
            }
        });
        write_registry_fixture(dir.path(), &profile, &release, &install);
        let report = network_roots_report(dir.path(), "testnet", Some(&genesis));
        assert_eq!(report.conflicts.len(), 1);
        assert_eq!(
            report.roots.get("r-gen").map(String::as_str),
            Some("rho:id:release")
        );
    }

    fn campaign_fixture(
        dir: &Path,
        campaign: &Value,
    ) -> (
        rhobuilder_chain::NetworkProfile,
        rhobuilder_chain::NetworkObservation,
    ) {
        let genesis = "6".repeat(64);
        let profile: rhobuilder_chain::NetworkProfile = serde_json::from_value(json!({
            "network": "testnet", "chain": "rholo",
            "networkId": "active", "shardId": "/testnet",
            "genesisBlockHash": genesis, "endpoint": "https://example.test",
            "status": "live", "deploy": "gated"
        }))
        .expect("profile");
        let observed = rhobuilder_chain::NetworkObservation {
            endpoint: "https://example.test".into(),
            network_id: Some("active".into()),
            shard_id: Some("/testnet".into()),
            node_version: None,
            node_build: None,
            height: None,
            finalized_height: None,
            genesis_block_hash: Some(genesis),
            status: json!({}),
            capabilities: json!({}),
            shards: json!({}),
        };
        std::fs::create_dir_all(dir.join("campaigns")).expect("campaigns");
        std::fs::create_dir_all(dir.join("install")).expect("install");
        std::fs::write(dir.join("campaigns/testnet.json"), campaign.to_string()).expect("campaign");
        std::fs::write(
            dir.join("install/index.json"),
            json!({"apps": {"r-cash": "49b441dea4f5561992387ed670ab263fcd5dd164"}}).to_string(),
        )
        .expect("index");
        (profile, observed)
    }

    fn approved_campaign() -> Value {
        json!({
            "schema": "rhobuilder.campaign/v1", "network": "testnet",
            "networkId": "active", "shardId": "/testnet",
            "genesisBlockHash": "6".repeat(64), "status": "approved",
            "approvalReference": "ticket-1", "approvedBy": "maintainer",
            "approvedAt": "2026-12-06T00:00:00Z",
            "window": {"startUnix": 900, "endUnix": 1100},
            "apps": ["r-cash"],
            "pins": {"r-cash": "49b441dea4f5561992387ed670ab263fcd5dd164"},
            "spend": {"maxDrops": 30000000}
        })
    }

    #[test]
    fn campaign_gate_requires_an_approved_identity_window_scope_and_pins() {
        let dir = tempfile::tempdir().expect("registry");
        let (profile, observed) = campaign_fixture(dir.path(), &approved_campaign());
        let requested = vec!["r-cash".to_string()];
        assert!(campaign_gate(
            dir.path(),
            "testnet",
            &profile,
            Some(&observed),
            &requested,
            1000
        )
        .is_ok());

        let mut wrong_genesis = approved_campaign();
        wrong_genesis["genesisBlockHash"] = json!("7".repeat(64));
        std::fs::write(
            dir.path().join("campaigns/testnet.json"),
            wrong_genesis.to_string(),
        )
        .expect("campaign");
        assert_eq!(
            campaign_gate(
                dir.path(),
                "testnet",
                &profile,
                Some(&observed),
                &requested,
                1000
            )
            .expect_err("identity")
            .0,
            "CampaignIdentityMismatch"
        );

        std::fs::write(
            dir.path().join("campaigns/testnet.json"),
            approved_campaign().to_string(),
        )
        .expect("campaign");
        assert_eq!(
            campaign_gate(
                dir.path(),
                "testnet",
                &profile,
                Some(&observed),
                &requested,
                2000
            )
            .expect_err("expired")
            .0,
            "CampaignExpired"
        );
        assert_eq!(
            campaign_gate(
                dir.path(),
                "testnet",
                &profile,
                Some(&observed),
                &["r-gen".to_string()],
                1000
            )
            .expect_err("scope")
            .0,
            "CampaignScope"
        );

        let mut tbd = approved_campaign();
        tbd["pins"]["r-cash"] = json!("TBD-review-required");
        std::fs::write(dir.path().join("campaigns/testnet.json"), tbd.to_string())
            .expect("campaign");
        assert_eq!(
            campaign_gate(
                dir.path(),
                "testnet",
                &profile,
                Some(&observed),
                &requested,
                1000
            )
            .expect_err("pin")
            .0,
            "CampaignPinMismatch"
        );

        std::fs::remove_file(dir.path().join("campaigns/testnet.json")).expect("remove");
        assert_eq!(
            campaign_gate(
                dir.path(),
                "testnet",
                &profile,
                Some(&observed),
                &requested,
                1000
            )
            .expect_err("missing")
            .0,
            "CampaignMissing"
        );
    }

    #[test]
    fn mainnet_activation_names_unmet_prerequisites_and_detects_a_premature_flip() {
        let dir = tempfile::tempdir().expect("registry");
        let networks = dir.path().join("networks");
        std::fs::create_dir_all(&networks).expect("networks");
        let mainnet = json!({
            "schema": "rhobuilder.network/v1", "network": "mainnet", "chain": "rholo",
            "networkId": null, "shardId": "/root", "genesisBlockHash": null,
            "endpoint": null, "status": "unavailable", "deploy": "refused",
            "faucet": null, "roots": {}
        });
        std::fs::write(networks.join("mainnet.json"), mainnet.to_string()).expect("profile");
        std::fs::write(
            networks.join("mainnet.activation.json"),
            include_str!("../../../registry/networks/mainnet.activation.json"),
        )
        .expect("activation");
        let report = mainnet_activation_report(dir.path());
        assert_eq!(report["ready"].as_bool(), Some(false));
        assert_eq!(report["refused"].as_bool(), Some(true));
        assert_eq!(report["prematureActivation"].as_bool(), Some(false));
        assert_eq!(report["unmet"].as_array().map(Vec::len), Some(8));

        let mut flipped = mainnet;
        flipped["deploy"] = json!("gated");
        std::fs::write(networks.join("mainnet.json"), flipped.to_string()).expect("profile");
        assert_eq!(
            mainnet_activation_report(dir.path())["prematureActivation"].as_bool(),
            Some(true)
        );
    }

    #[test]
    fn every_known_error_kind_has_a_hint() {
        for kind in [
            "Usage",
            "OutsideWorkspace",
            "IdentityMismatch",
            "NetworkGated",
            "SigningIdentity",
            "LegacySigningRefused",
            "OpCacheSchemeMismatch",
            "SigningDomainRefused",
            "ProfileError",
            "NoEndpoint",
            "LiveExecutionGated",
            "ConfirmationMismatch",
            "UnsafeKey",
            "UnsafeKeyPath",
            "MissingKey",
            "Keystore",
            "MissingDependency",
            "RootConflict",
            "CampaignMissing",
            "CampaignIdentityMismatch",
            "CampaignExpired",
            "CampaignScope",
            "CampaignPinMismatch",
            "MainnetRefused",
            "PrematureActivation",
            "UnresolvedPlaceholder",
            "InstallError",
            "InstallFailed",
            "PartialRoot",
            "Verification",
            "NodeUnavailable",
            "BadResponse",
            "Http",
            "NotRun",
            "PreviousGenesis",
            "CallFailed",
            "FundingError",
            "InvalidAddress",
            "DevnetAddressOnly",
            "FundingTimeout",
            "RateLimited",
            "FaucetRefused",
            "NodeDegraded",
            "TermTooLarge",
            "State",
            "MissingPlan",
            "PlanWrite",
            "ProvenanceMissing",
            "ProvenanceError",
            "ProvenanceExists",
            "EvidenceWrite",
            "TraceError",
            "ReviewMissing",
            "ReviewError",
            "StageGate",
            "StageError",
            "GateNotRun",
            "FormalVendor",
            "GateFailure",
            "GateError",
            "FormalError",
            "DemoProject",
            "DesignError",
            "RegistryError",
            "InstallPlanError",
            "Io",
            "Json",
            "ScaffoldError",
            "ChainError",
            "PlanError",
            "AppPlanError",
            "UnknownPrimitive",
            "UnknownVertex",
            "WrongPassword",
            "WeakPassword",
            "WalletExists",
            "WalletMissing",
            "NoFaucet",
            "Wallet",
            "AnUnknownFutureKind",
        ] {
            let (_, hint) = error_copy(kind);
            assert!(hint.is_some(), "{kind} has no hint");
        }
    }

    #[test]
    fn an_empty_app_filter_is_refused() {
        assert!(app_list_checked(Some("")).is_err());
        assert!(app_list_checked(Some(" , ")).is_err());
        assert_eq!(
            app_list_checked(Some("r-sure, r-gen")).expect("apps"),
            vec!["r-sure".to_string(), "r-gen".to_string()]
        );
        assert_eq!(app_list_checked(None).expect("default").len(), 5);
    }

    #[test]
    fn a_demo_project_is_detected_and_refused() {
        let directory =
            std::env::temp_dir().join(format!("rhobuilder-demo-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&directory);
        std::fs::create_dir_all(&directory).expect("tempdir");
        std::fs::write(
            directory.join(".rhobuilder.json"),
            r#"{"schema":"rhobuilder.app/v1","demo":true}"#,
        )
        .expect("manifest");
        assert!(demo_project(&directory));
        std::fs::write(
            directory.join(".rhobuilder.json"),
            r#"{"schema":"rhobuilder.app/v1","demo":false}"#,
        )
        .expect("manifest");
        assert!(!demo_project(&directory));
        let _ = std::fs::remove_dir_all(&directory);
    }

    #[test]
    fn wallet_read_endpoint_prefers_the_profile_explore_endpoint() {
        let _guard = ENV_LOCK
            .lock()
            .unwrap_or_else(|_| panic!("endpoint env lock"));
        let mut profile = rhobuilder_chain::NetworkProfile {
            schema: None,
            network: "testnet".into(),
            chain: "rholo".into(),
            network_id: None,
            shard_id: "/testnet".into(),
            genesis_block_hash: None,
            endpoint: Some("https://deploy.example".into()),
            explore_endpoint: Some("https://read.example".into()),
            status: "live".into(),
            deploy: "gated".into(),
            faucet: None,
            phlo: None,
            observed: None,
        };
        assert_eq!(
            wallet_read_endpoint(&profile, "testnet").as_deref(),
            Some("https://read.example")
        );
        profile.explore_endpoint = None;
        assert_eq!(
            wallet_read_endpoint(&profile, "testnet").as_deref(),
            Some("https://deploy.example")
        );
    }

    #[test]
    fn wallet_read_endpoint_uses_a_matching_tenant_explore_url() {
        let _guard = ENV_LOCK
            .lock()
            .unwrap_or_else(|_| panic!("endpoint env lock"));
        let profile = rhobuilder_chain::NetworkProfile {
            schema: None,
            network: "testnet".into(),
            chain: "rholo".into(),
            network_id: None,
            shard_id: "/testnet".into(),
            genesis_block_hash: None,
            endpoint: Some("https://deploy.example".into()),
            explore_endpoint: None,
            status: "live".into(),
            deploy: "gated".into(),
            faucet: None,
            phlo: None,
            observed: None,
        };
        std::env::set_var("RHOBUILDER_EXPLORE_URL", "http://read.example/");
        std::env::set_var("RHOBUILDER_TENANT_NETWORK", "testnet");
        assert_eq!(
            wallet_read_endpoint(&profile, "testnet").as_deref(),
            Some("http://read.example")
        );
        std::env::set_var("RHOBUILDER_TENANT_NETWORK", "devnet");
        assert_eq!(
            wallet_read_endpoint(&profile, "testnet").as_deref(),
            Some("https://deploy.example")
        );
        std::env::remove_var("RHOBUILDER_EXPLORE_URL");
        std::env::remove_var("RHOBUILDER_TENANT_NETWORK");
    }

    #[test]
    fn cli_parses_wallet_commands() {
        for argv in [
            vec!["rhobuilder", "wallet", "create", "--password-stdin"],
            vec!["rhobuilder", "wallet", "import", "--stdin"],
            vec!["rhobuilder", "wallet", "status"],
            vec!["rhobuilder", "wallet", "unlock", "--password-stdin"],
            vec![
                "rhobuilder",
                "wallet",
                "balance",
                "--network",
                "testnet",
                "--password-stdin",
            ],
            vec!["rhobuilder", "wallet", "fund", "--plan", "--password-stdin"],
        ] {
            assert!(Cli::try_parse_from(argv.clone()).is_ok(), "{argv:?}");
        }
    }

    #[test]
    fn deploy_wallet_and_keys_are_mutually_exclusive() {
        assert!(Cli::try_parse_from([
            "rhobuilder",
            "deploy",
            "execute",
            "--project",
            "app",
            "--execute",
            "--wallet",
            "wallet.json",
            "--keys",
            "keys.json",
        ])
        .is_err());
        assert!(Cli::try_parse_from([
            "rhobuilder",
            "deploy",
            "execute",
            "--project",
            "app",
            "--execute",
            "--wallet",
            "wallet.json",
            "--password-stdin",
        ])
        .is_ok());
    }

    #[test]
    fn design_source_requires_path_or_stdin() {
        assert!(Cli::try_parse_from(["rhobuilder", "design", "validate"]).is_err());
        assert!(Cli::try_parse_from([
            "rhobuilder",
            "design",
            "validate",
            "--path",
            "design.json",
            "--stdin",
        ])
        .is_err());
        assert!(Cli::try_parse_from(["rhobuilder", "design", "validate", "--stdin"]).is_ok());
    }

    #[test]
    fn cli_parses_version_with_json() {
        let cli = Cli::try_parse_from(["rhobuilder", "--json", "version"]);
        assert!(cli.is_ok());
    }

    #[test]
    fn cli_parses_chain_probe() {
        let cli = Cli::try_parse_from([
            "rhobuilder",
            "--json",
            "--registry",
            "registry",
            "chain",
            "probe",
            "--network",
            "testnet",
        ])
        .expect("parse");
        assert!(cli.json);
        assert_eq!(cli.registry, PathBuf::from("registry"));
    }

    #[test]
    fn cli_parses_baseline_plan() {
        let cli = Cli::try_parse_from([
            "rhobuilder",
            "--json",
            "baseline",
            "plan",
            "--network",
            "testnet",
        ])
        .expect("parse");
        assert!(cli.json);
    }

    #[test]
    fn cli_parses_legacy_signing_on_signed_commands() {
        assert!(Cli::try_parse_from([
            "rhobuilder",
            "baseline",
            "run",
            "--network",
            "devnet",
            "--dry-run",
            "--legacy-signing",
        ])
        .is_ok());
        assert!(Cli::try_parse_from([
            "rhobuilder",
            "deploy",
            "execute",
            "--project",
            "app",
            "--network",
            "devnet",
            "--dry-run",
            "--legacy-signing",
        ])
        .is_ok());
        assert!(Cli::try_parse_from([
            "rhobuilder",
            "chain",
            "call",
            "--network",
            "devnet",
            "--keys",
            "keys.json",
            "--term",
            "Nil",
            "--execute",
            "--legacy-signing",
        ])
        .is_ok());
    }

    #[test]
    fn cli_parses_scaffold_plan() {
        let cli = Cli::try_parse_from([
            "rhobuilder",
            "--json",
            "new",
            "/tmp/demo",
            "--design",
            "fixtures/designs/booking.json",
            "--template",
            "headless",
            "--plan",
            "--force",
        ])
        .expect("parse");
        assert!(cli.json);
        assert_eq!(cli.registry, PathBuf::from("registry"));
        assert_eq!(cli.templates, PathBuf::from("templates/dapp"));
    }

    #[test]
    fn cli_parses_registry_drift() {
        let cli = Cli::try_parse_from([
            "rhobuilder",
            "--json",
            "registry",
            "drift",
            "--source-root",
            "/tmp/rhobuilder-siblings",
            "--strict",
        ])
        .expect("parse");
        assert!(cli.json);
    }

    #[test]
    fn a_stage_gate_without_evidence_is_not_ok() {
        let directory = tempfile::tempdir().expect("tempdir");
        let gate = stage_gate(directory.path());
        assert_eq!(gate["ok"], false);
        assert_eq!(gate["status"], "missing");
    }

    #[test]
    fn deploy_plan_accepts_an_output_file() {
        let cli = Cli::try_parse_from([
            "rhobuilder",
            "deploy",
            "plan",
            "--project",
            "designs/booking",
            "--network",
            "testnet",
            "--out",
            "/tmp/plan.json",
        ])
        .expect("parse");
        match cli.command {
            Command::Deploy {
                command: DeployCommand::Plan { out, .. },
            } => assert_eq!(out.as_deref(), Some(Path::new("/tmp/plan.json"))),
            _ => panic!("expected deploy plan"),
        }
    }

    #[test]
    fn version_envelope_is_versioned() {
        let envelope = json!({
            "schema": rhobuilder_core::schema("version"),
            "ok": true,
        });
        assert_eq!(envelope["schema"], "rhobuilder.version/v1");
        assert_eq!(envelope["ok"], true);
    }

    #[test]
    fn funding_error_kinds_distinguish_timeout_and_rate_limit() {
        assert_eq!(
            funding_kind(&funding::FundingError::Timeout),
            "FundingTimeout"
        );
        assert_eq!(
            funding_kind(&funding::FundingError::RateLimited),
            "RateLimited"
        );
    }

    #[test]
    fn version_features_cover_the_wallet_surface() {
        for feature in [
            "wallet-address",
            "wallet-balance-address",
            "wallet-fund-address",
            "wallet-export-keystore",
        ] {
            assert!(CLI_FEATURES.contains(&feature), "missing {feature}");
        }
    }
}
