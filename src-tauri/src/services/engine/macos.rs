use crate::entities::{
    BinaryInstallPlan, ColimaEngineStopProgress, ColimaHost, ColimaProfileStatus, ColimaVm,
    ColimaVmSettingsChanges, DockerCliContext, Engine, EngineChoice, EngineLicense, EngineOptions,
    EngineRemoval, EngineSetup, NookatEngineOption, TerminalSetup,
};
use crate::services::binary_install::{
    install_plan, install_releases, pinned_releases, program_licenses, Downloader, InstallEvent,
    ReleaseArtifact,
};
use crate::services::colima::{
    colima_docker_context_name, colima_home, colima_profile_name, docker_responds_on,
    has_colima_profile, parse_current_docker_context, parse_profile_config, performance_warnings,
    ColimaProfileConfig, ManagedColima, NookatEngine, PROFILE_ENV_VAR,
};
use crate::services::engine::{
    belongs_to_the_user, find_detected_engine, nookat_engine_state, should_stop_vm, stop_if_unused,
    ColimaInstallation, CommandProgress, InstalledColima,
};
use crate::services::engine_removal::{self, delete_vm_for_a_new_setup, RemovalOperations};
use crate::services::engine_setup::{start_setup, SetupOperations};
use crate::services::shell::{
    colima_profile_status, inspect_current_docker_context, installed_colima_profile_status,
    is_colima_available, is_docker_command_available, list_colima_instances, read_colima_host,
    start_colima, stop_colima, use_docker_context, user_installed_colima, DockerOfTheLoginShell,
};
use crate::services::terminal_setup::{
    read_docker_in_terminal, remove_nookat_context, use_nookat_context,
};
use crate::services::{store_engine_choice_if_undecided, terminal_setup, ConfigService};
use crate::state::{CurrentEngineSetup, SharedEngineState};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tracing::{debug, instrument, warn};

const ENGINE_SETUP_UPDATE: &str = "engine-setup-update";

const STATUS_POLL_INTERVAL: Duration = Duration::from_millis(500);
const DOCKER_READY_TIMEOUT: Duration = Duration::from_secs(60);
const VM_STOP_TIMEOUT: Duration = Duration::from_secs(60);

fn emit(app_handle: &AppHandle, event: &str, payload: impl Serialize + Clone) {
    if let Err(e) = app_handle.emit(event, payload) {
        warn!("Failed to emit {}: {}", event, e);
    }
}

fn home_dir() -> Result<PathBuf, String> {
    dirs::home_dir().ok_or_else(|| "Could not determine home directory".to_string())
}

fn colima_home_of_the_user(home: &Path) -> PathBuf {
    colima_home(home, |name| std::env::var(name).ok(), |dir| dir.exists())
}

fn engine_in_use() -> Result<EngineChoice, String> {
    let choice = ConfigService::get_config()?.engine.choice;
    Ok(choice.unwrap_or(EngineChoice::DetectedEngine))
}

fn managed_colima() -> Result<ManagedColima, String> {
    colima_of(engine_in_use()?)
}

fn colima_of(choice: EngineChoice) -> Result<ManagedColima, String> {
    let home = home_dir()?;
    Ok(match choice {
        EngineChoice::NookatEngine => ManagedColima::NookatEngine(NookatEngine::in_home(&home)),
        EngineChoice::DetectedEngine => ManagedColima::OfTheUser {
            home: colima_home_of_the_user(&home),
            profile: colima_profile_name(std::env::var(PROFILE_ENV_VAR).ok().as_deref()),
        },
    })
}

pub fn managed_colima_endpoint() -> Option<String> {
    managed_colima().ok().map(|colima| colima.docker_endpoint())
}

pub fn engine_choice() -> Option<EngineChoice> {
    ConfigService::get_config().ok()?.engine.choice
}

pub fn store_choice_if_undecided(choice: EngineChoice) -> Result<(), String> {
    store_engine_choice_if_undecided(&ConfigService::get_config_path()?, choice)
}

pub fn user_has_colima_profile() -> bool {
    home_dir().is_ok_and(|home| has_colima_profile(&colima_home_of_the_user(&home)))
}

pub fn is_setup_remembered() -> bool {
    ConfigService::get_config().is_ok_and(|config| config.engine.setup_unfinished)
}

pub fn remember_setup(unfinished: bool) -> Result<(), String> {
    ConfigService::update_config(|config| config.engine.setup_unfinished = unfinished)
}

pub fn nookat_engine_endpoint() -> Option<String> {
    let home = home_dir().ok()?;
    Some(ManagedColima::NookatEngine(NookatEngine::in_home(&home)).docker_endpoint())
}

pub async fn installed_managed_colima(
    app_handle: &AppHandle,
) -> Result<Option<InstalledColima>, String> {
    read_installed_colima(app_handle, &managed_colima()?).await
}

async fn read_installed_colima(
    app_handle: &AppHandle,
    colima: &ManagedColima,
) -> Result<Option<InstalledColima>, String> {
    let vm = installed_colima_profile_status(app_handle, colima).await?;

    Ok(vm.map(|vm| InstalledColima {
        choice: colima.choice(),
        endpoint: colima.docker_endpoint(),
        profile: colima.profile_name().to_string(),
        vm,
    }))
}

pub fn docker_context_before_nookat() -> Option<String> {
    ConfigService::get_config()
        .ok()?
        .engine
        .docker_context_before_nookat
}

fn has_only_nookat_programs() -> bool {
    let nookat_programs_are_installed =
        home_dir().is_ok_and(|home| NookatEngine::in_home(&home).colima().is_file());
    nookat_programs_are_installed && !user_has_colima_profile()
}

pub async fn read_colima_installation(app_handle: &AppHandle) -> ColimaInstallation {
    let installed = match colima_of(EngineChoice::DetectedEngine) {
        Ok(colima) => read_installed_colima(app_handle, &colima)
            .await
            .ok()
            .flatten(),
        Err(_) => None,
    };

    ColimaInstallation {
        installed,
        has_only_nookat_programs: has_only_nookat_programs(),
    }
}

#[instrument(skip_all, err)]
pub async fn is_managed_colima_available(app_handle: &AppHandle) -> Result<bool, String> {
    let colima = managed_colima()?;
    if !is_colima_available(app_handle, &colima).await? {
        return Ok(false);
    }

    match &colima {
        ManagedColima::OfTheUser { .. } if has_only_nookat_programs() => {
            let vm = colima_profile_status(app_handle, &colima).await;
            Ok(vm.map_or(true, |vm| belongs_to_the_user(true, vm)))
        }
        _ => Ok(true),
    }
}

#[instrument(skip_all, err)]
pub async fn read_engine_options(
    app_handle: &AppHandle,
    connected: Option<&Engine>,
) -> Result<Option<EngineOptions>, String> {
    let choice = ConfigService::get_config()?.engine.choice;
    let nookat_engine = colima_of(EngineChoice::NookatEngine)?;
    let managed_colima_endpoint = colima_of(EngineChoice::DetectedEngine)?.docker_endpoint();

    let (nookat_engine_vm, detected_engine) = tokio::join!(
        installed_colima_profile_status(app_handle, &nookat_engine),
        find_detected_engine(app_handle, connected, &managed_colima_endpoint),
    );
    let state = nookat_engine_vm
        .map(nookat_engine_state)
        .inspect_err(|e| warn!("Failed to read the state of Nookat Engine: {}", e))
        .ok();

    Ok(Some(EngineOptions {
        choice,
        nookat_engine: NookatEngineOption { state },
        detected_engine,
    }))
}

#[instrument(skip_all, err)]
pub async fn stop_engine_not_in_use(
    app_handle: &AppHandle,
    setup: &CurrentEngineSetup,
    engine: EngineChoice,
) -> Result<(), String> {
    stop_if_unused(
        engine,
        setup,
        || Ok(ConfigService::get_config()?.engine.choice),
        || stop_without_events(app_handle, engine),
    )
    .await
}

async fn stop_without_events(app_handle: &AppHandle, engine: EngineChoice) -> Result<(), String> {
    let colima = colima_of(engine)?;
    let is_running = installed_colima_profile_status(app_handle, &colima)
        .await
        .map(|vm| vm == Some(ColimaProfileStatus::Running));
    if !should_stop_vm(&is_running) {
        debug!("The unused engine was not running, nothing to stop");
        return Ok(());
    }

    stop_colima(app_handle, &colima).await?;
    wait_for_colima_stopped(app_handle, &colima).await
}

fn read_profile_config(path: &Path) -> Option<ColimaProfileConfig> {
    let yaml = std::fs::read_to_string(path)
        .inspect_err(|e| warn!("Failed to read Colima profile config {:?}: {}", path, e))
        .ok()?;

    parse_profile_config(&yaml)
        .inspect_err(|e| warn!("Failed to parse Colima profile config {:?}: {}", path, e))
        .ok()
}

#[instrument(skip_all, err)]
pub async fn read_colima_vm(app_handle: &AppHandle) -> Result<ColimaVm, String> {
    describe_colima_vm(app_handle, &managed_colima()?).await
}

async fn describe_colima_vm(
    app_handle: &AppHandle,
    colima: &ManagedColima,
) -> Result<ColimaVm, String> {
    let host = read_colima_host(app_handle).await?;
    let instances = list_colima_instances(app_handle, colima).await?;
    let instance = instances
        .iter()
        .find(|instance| instance.name == colima.profile_name());
    let config = instance.and_then(|_| read_profile_config(&colima.profile_config_path()));

    let profile = colima.describe_profile(instance, config.as_ref(), &host);
    let warnings = performance_warnings(&profile, &host);
    let docker_context = match colima {
        ManagedColima::OfTheUser { .. } => {
            read_docker_cli_context(app_handle, &colima.docker_socket()).await
        }
        ManagedColima::NookatEngine(_) => None,
    };

    Ok(ColimaVm {
        profile,
        host,
        warnings,
        docker_context,
    })
}

async fn read_docker_cli_context(
    app_handle: &AppHandle,
    colima_socket: &Path,
) -> Option<DockerCliContext> {
    inspect_current_docker_context(app_handle)
        .await
        .and_then(|output| parse_current_docker_context(&output, colima_socket))
        .inspect_err(|e| warn!("Failed to read the current Docker context: {}", e))
        .ok()
}

#[instrument(skip_all, err)]
pub async fn use_colima_docker_context(app_handle: &AppHandle) -> Result<(), String> {
    match managed_colima()? {
        ManagedColima::OfTheUser { profile, .. } => {
            use_docker_context(app_handle, &colima_docker_context_name(&profile)).await
        }
        ManagedColima::NookatEngine(engine) => {
            use_context_of_nookat_engine(app_handle, engine).await
        }
    }
}

async fn use_context_of_nookat_engine(
    app_handle: &AppHandle,
    engine: NookatEngine,
) -> Result<(), String> {
    use_nookat_context(
        &DockerOfTheLoginShell(app_handle),
        &ManagedColima::NookatEngine(engine).docker_endpoint(),
        |before| remember_docker_context(Some(before)),
    )
    .await
}

fn remember_docker_context(before_nookat: Option<&str>) -> Result<(), String> {
    ConfigService::update_config(|config| {
        config.engine.docker_context_before_nookat = before_nookat.map(str::to_string);
    })
}

#[instrument(skip_all, err)]
pub async fn read_terminal_setup(app_handle: &AppHandle) -> Result<Option<TerminalSetup>, String> {
    let home = home_dir()?;
    let nookat_engine_chosen = matches!(managed_colima()?, ManagedColima::NookatEngine(_));
    let files = terminal_setup::read(&home)?;
    let can_be_connected = nookat_engine_chosen && terminal_setup::docker_is_installed(&home);
    if !files.connected && !can_be_connected {
        return Ok(None);
    }

    let shell_files_to_change = if files.connected {
        Vec::new()
    } else {
        terminal_setup::shell_files_to_change(&home)?
    };
    let nookat_engine = ManagedColima::NookatEngine(NookatEngine::in_home(&home));
    let docker = read_docker_in_terminal(
        &DockerOfTheLoginShell(app_handle),
        &nookat_engine.docker_endpoint(),
    )
    .await
    .ok();

    Ok(Some(TerminalSetup {
        nookat_engine_chosen,
        files,
        shell_files_to_change,
        docker,
    }))
}

#[instrument(skip_all, err)]
pub async fn connect_terminal_to_nookat_engine(app_handle: &AppHandle) -> Result<(), String> {
    match managed_colima()? {
        ManagedColima::OfTheUser { .. } => {
            Err("Only Nookat Engine can be connected to the terminal".to_string())
        }
        ManagedColima::NookatEngine(engine) => {
            terminal_setup::connect(&home_dir()?)?;
            use_context_of_nookat_engine(app_handle, engine).await
        }
    }
}

#[instrument(skip_all, err)]
pub async fn disconnect_terminal_from_nookat_engine(app_handle: &AppHandle) -> Result<(), String> {
    let context_before = ConfigService::get_config()?
        .engine
        .docker_context_before_nookat;
    let context_removed = remove_nookat_context(
        &DockerOfTheLoginShell(app_handle),
        context_before.as_deref(),
    )
    .await;
    terminal_setup::disconnect(&home_dir()?)?;
    context_removed?;
    remember_docker_context(None)
}

#[instrument(skip_all, err)]
pub async fn binary_install_plan(app_handle: &AppHandle) -> Result<BinaryInstallPlan, String> {
    let host = read_colima_host(app_handle).await?;
    Ok(install_plan(
        &pinned_releases(host.architecture),
        &NookatEngine::in_home(&home_dir()?).programs_prefix(),
    ))
}

#[instrument(skip_all)]
pub fn engine_licenses() -> Vec<EngineLicense> {
    program_licenses()
}

async fn is_colima_running(app_handle: &AppHandle, colima: &ManagedColima) -> Result<bool, String> {
    Ok(colima_profile_status(app_handle, colima).await? == ColimaProfileStatus::Running)
}

struct NookatEngineOnThisMac {
    app_handle: AppHandle,
    engine: NookatEngine,
    colima: ManagedColima,
}

impl NookatEngineOnThisMac {
    fn new(app_handle: &AppHandle) -> Result<Self, String> {
        let engine = NookatEngine::in_home(&home_dir()?);
        Ok(Self {
            app_handle: app_handle.clone(),
            colima: ManagedColima::NookatEngine(engine.clone()),
            engine,
        })
    }

    async fn forget_connection(&self) {
        self.app_handle
            .state::<SharedEngineState>()
            .forget_connection()
            .await;
    }

    async fn colima_of_the_user_needs_the_programs(&self) -> bool {
        user_has_colima_profile()
            && !user_installed_colima(&self.app_handle)
                .await
                .unwrap_or(false)
    }
}

impl SetupOperations for NookatEngineOnThisMac {
    async fn read_host(&self) -> Result<ColimaHost, String> {
        read_colima_host(&self.app_handle).await
    }

    async fn install_programs(
        &self,
        releases: &[ReleaseArtifact],
        mut on_event: impl FnMut(&InstallEvent) + Send,
    ) -> Result<(), String> {
        install_releases(
            &Downloader::new()?,
            releases,
            &self.engine.programs_prefix(),
            |event| on_event(&event),
        )
        .await
    }

    async fn describe_vm(&self) -> Result<ColimaVm, String> {
        describe_colima_vm(&self.app_handle, &self.colima).await
    }

    async fn start_vm(
        &self,
        vm: &ColimaVm,
        on_line: impl FnMut(&str) + Send,
    ) -> Result<(), String> {
        let args = start_args_for(&self.colima, vm, &ColimaVmSettingsChanges::default())?;
        start_colima(&self.app_handle, &self.colima, &args, on_line).await
    }

    async fn wait_for_docker(&self) -> Result<(), String> {
        wait_for_docker_to_respond(&self.colima.docker_socket()).await
    }

    async fn choose_nookat_engine(&self) -> Result<(), String> {
        ConfigService::update_config(|config| config.choose_engine(EngineChoice::NookatEngine))?;
        self.forget_connection().await;
        Ok(())
    }
}

impl RemovalOperations for NookatEngineOnThisMac {
    async fn disconnect_terminal(&self) -> Result<(), String> {
        if is_docker_command_available(&self.app_handle).await? {
            disconnect_terminal_from_nookat_engine(&self.app_handle).await
        } else {
            terminal_setup::disconnect(&home_dir()?).map(|_| ())
        }
    }

    async fn delete_vm(&self) -> Result<(), String> {
        let deleted = engine_removal::delete_vm(&self.engine).await;
        self.forget_connection().await;
        deleted
    }

    async fn forget_the_engine(&self) -> Result<(), String> {
        ConfigService::update_config(|config| config.forget_nookat_engine())?;
        self.forget_connection().await;
        Ok(())
    }

    async fn delete_programs(&self) -> Result<EngineRemoval, String> {
        let programs_kept_for_colima = self.colima_of_the_user_needs_the_programs().await;
        engine_removal::delete_programs(&self.engine, programs_kept_for_colima).await?;
        Ok(EngineRemoval {
            programs_kept_for_colima,
        })
    }
}

#[instrument(skip_all, err)]
pub async fn start_nookat_engine_setup(
    app_handle: &AppHandle,
    current: &CurrentEngineSetup,
) -> Result<EngineSetup, String> {
    let operations = NookatEngineOnThisMac::new(app_handle)?;
    let engine = operations.engine.clone();
    let app_handle = app_handle.clone();

    let requested = current.request();
    if let Err(e) = remember_setup(true) {
        warn!("Nookat will not offer to continue this setup after a restart: {e}");
    }
    Ok(
        start_setup(operations, engine, requested, move |setup: &EngineSetup| {
            emit(&app_handle, ENGINE_SETUP_UPDATE, setup)
        })
        .await,
    )
}

#[instrument(skip_all, err)]
pub async fn reset_engine_of_nookat(
    app_handle: &AppHandle,
    current: &CurrentEngineSetup,
) -> Result<EngineSetup, String> {
    delete_vm_for_a_new_setup(&NookatEngineOnThisMac::new(app_handle)?, current).await?;
    start_nookat_engine_setup(app_handle, current).await
}

#[instrument(skip_all, err)]
pub async fn remove_engine_of_nookat(
    app_handle: &AppHandle,
    current: &CurrentEngineSetup,
) -> Result<EngineRemoval, String> {
    engine_removal::remove(&NookatEngineOnThisMac::new(app_handle)?, current).await
}

fn start_args_for(
    colima: &ManagedColima,
    vm: &ColimaVm,
    changes: &ColimaVmSettingsChanges,
) -> Result<Vec<String>, String> {
    let existing_settings =
        (vm.profile.status != ColimaProfileStatus::Missing).then_some(&vm.profile.settings);
    colima.start_args(existing_settings, changes, &vm.host)
}

#[instrument(skip_all, err)]
pub async fn start_colima_vm(
    app_handle: &AppHandle,
    setup: &CurrentEngineSetup,
    changes: ColimaVmSettingsChanges,
) -> Result<(), String> {
    let start = setup.begin_vm_start(engine_in_use)?;
    start_vm_of(app_handle, colima_of(start.engine())?, changes).await
}

async fn start_vm_of(
    app_handle: &AppHandle,
    colima: ManagedColima,
    changes: ColimaVmSettingsChanges,
) -> Result<(), String> {
    debug!("Starting Colima VM with changes: {:?}", changes);

    let task_app_handle = app_handle.clone();
    let vm_handle = tokio::spawn(async move {
        let app_handle = task_app_handle;
        let report = |progress: &CommandProgress| {
            emit(&app_handle, "vm-startup-progress", progress.current());
        };

        let mut progress = CommandProgress::new(
            "Checking the virtual machine...",
            "Verifying current VM status",
            "Checking the virtual machine",
        );
        report(&progress);

        let vm = match describe_colima_vm(&app_handle, &colima).await {
            Ok(vm) => vm,
            Err(e) => {
                progress.fail(
                    "VM startup failed",
                    &format!("Failed to read the virtual machine settings: {}", e),
                    &e,
                );
                report(&progress);
                return Err(e);
            }
        };

        if vm.profile.status == ColimaProfileStatus::Running {
            progress.succeed("Already running", "The virtual machine is already running");
            report(&progress);
            return Ok(());
        }

        let args = match start_args_for(&colima, &vm, &changes) {
            Ok(args) => args,
            Err(e) => {
                progress.fail("VM startup failed", &e, &e);
                report(&progress);
                return Err(e);
            }
        };
        progress.begin_command(
            "Starting VM...",
            "Starting the virtual machine. This can take a few minutes.",
            &format!("colima {}", args.join(" ")),
        );
        report(&progress);

        let started = start_colima(&app_handle, &colima, &args, |line| {
            progress.output_line(line);
            report(&progress);
        })
        .await;

        if let Err(e) = started {
            progress.fail("VM startup failed", &e, &e);
            report(&progress);
            return Err(e);
        }

        progress.begin(
            "Validating startup...",
            "Testing Docker connectivity",
            "Checking that Docker answers",
        );
        report(&progress);

        if let Err(e) = wait_for_docker_to_respond(&colima.docker_socket()).await {
            progress.fail(
                "Validation failed",
                &format!("Failed to validate startup: {}", e),
                &e,
            );
            report(&progress);
            return Err(e);
        }

        progress.succeed(
            "VM startup complete",
            "The virtual machine started successfully",
        );
        report(&progress);

        Ok(())
    });

    let result = vm_handle
        .await
        .map_err(|e| format!("VM startup task failed: {}", e))?;

    match &result {
        Ok(()) => emit(app_handle, "vm-startup-complete", ()),
        Err(e) => emit(app_handle, "vm-startup-error", e),
    }

    result
}

#[instrument(skip_all, err)]
async fn wait_for_docker_to_respond(colima_socket: &Path) -> Result<(), String> {
    let mut last_validation_error = String::new();

    let poll = async {
        loop {
            match docker_responds_on(colima_socket).await {
                Ok(()) => return,
                Err(e) => {
                    debug!("Docker is not responding yet: {}", e);
                    last_validation_error = e;
                }
            }

            tokio::time::sleep(STATUS_POLL_INTERVAL).await;
        }
    };

    if tokio::time::timeout(DOCKER_READY_TIMEOUT, poll)
        .await
        .is_ok()
    {
        debug!("Docker is responding after Colima startup");
        return Ok(());
    }

    Err(format!(
        "Docker did not respond within {} seconds after the virtual machine started: {}",
        DOCKER_READY_TIMEOUT.as_secs(),
        last_validation_error
    ))
}

#[instrument(skip_all, err)]
async fn wait_for_colima_stopped(
    app_handle: &AppHandle,
    colima: &ManagedColima,
) -> Result<(), String> {
    let mut last_status_check_error: Option<String> = None;

    let poll = async {
        loop {
            match is_colima_running(app_handle, colima).await {
                Ok(false) => return,
                Ok(true) => last_status_check_error = None,
                Err(e) => {
                    warn!("Failed to check Colima status while stopping: {}", e);
                    last_status_check_error = Some(e);
                }
            }

            tokio::time::sleep(STATUS_POLL_INTERVAL).await;
        }
    };

    if tokio::time::timeout(VM_STOP_TIMEOUT, poll).await.is_ok() {
        debug!("Colima VM reported as stopped");
        return Ok(());
    }

    Err(match last_status_check_error {
        Some(e) => format!(
            "The virtual machine did not report as stopped within {} seconds; the last status check failed: {}",
            VM_STOP_TIMEOUT.as_secs(),
            e
        ),
        None => format!(
            "The virtual machine did not report as stopped within {} seconds",
            VM_STOP_TIMEOUT.as_secs()
        ),
    })
}

#[instrument(skip_all, err)]
pub async fn stop_colima_vm(app_handle: &AppHandle) -> Result<(), String> {
    stop_vm_of(app_handle, managed_colima()?).await
}

async fn stop_vm_of(app_handle: &AppHandle, colima: ManagedColima) -> Result<(), String> {
    debug!("Stopping Colima VM");

    let task_app_handle = app_handle.clone();
    let vm_handle = tokio::spawn(async move {
        let app_handle = task_app_handle;
        let report = |progress: &ColimaEngineStopProgress| {
            emit(&app_handle, "vm-stop-progress", progress);
        };

        let mut progress = ColimaEngineStopProgress {
            step: "Stopping the virtual machine...".to_string(),
            message: "Stopping the virtual machine".to_string(),
            percentage: 10,
            logs: vec![],
        };
        report(&progress);

        progress.step = "Checking the virtual machine...".to_string();
        progress.message = "Verifying current VM status".to_string();
        progress.percentage = 20;
        progress
            .logs
            .push("[INFO] Checking the virtual machine".to_string());
        report(&progress);

        if !should_stop_vm(&is_colima_running(&app_handle, &colima).await) {
            progress.step = "The virtual machine is already stopped".to_string();
            progress.message = "The virtual machine was not running, nothing to stop".to_string();
            progress.percentage = 100;
            progress
                .logs
                .push("[INFO] The virtual machine is already stopped".to_string());
            report(&progress);
            return Ok(progress);
        }

        progress.step = "Stopping VM...".to_string();
        progress.message = "Stopping the virtual machine".to_string();
        progress.percentage = 40;
        progress
            .logs
            .push("[INFO] Stopping the virtual machine".to_string());
        report(&progress);

        if let Err(e) = stop_colima(&app_handle, &colima).await {
            progress.step = "VM stop failed".to_string();
            progress.message = e.clone();
            progress.percentage = 100;
            progress.logs.push(format!("[ERROR] {}", e));
            report(&progress);
            return Err(e);
        }

        progress.step = "Confirming VM shutdown...".to_string();
        progress.message = "Waiting for the virtual machine to report as stopped".to_string();
        progress.percentage = 70;
        progress
            .logs
            .push("[INFO] Waiting for the virtual machine to report as stopped".to_string());
        report(&progress);

        if let Err(e) = wait_for_colima_stopped(&app_handle, &colima).await {
            progress.step = "VM stop failed".to_string();
            progress.message = e.clone();
            progress.percentage = 100;
            progress.logs.push(format!("[ERROR] {}", e));
            report(&progress);
            return Err(e);
        }

        progress.step = "VM stop complete".to_string();
        progress.message = "The virtual machine stopped successfully".to_string();
        progress.percentage = 100;
        progress
            .logs
            .push("[INFO] The virtual machine stopped successfully".to_string());
        report(&progress);

        Ok(progress)
    });

    let result = vm_handle
        .await
        .map_err(|e| format!("VM stop task failed: {}", e))?;

    match &result {
        Ok(final_progress) => emit(app_handle, "vm-stop-complete", final_progress),
        Err(e) => emit(app_handle, "vm-stop-error", e),
    }

    result.map(|_| ())
}

#[instrument(skip_all, err)]
pub async fn restart_colima_vm(
    app_handle: &AppHandle,
    setup: &CurrentEngineSetup,
    changes: ColimaVmSettingsChanges,
) -> Result<(), String> {
    debug!("Restarting Colima VM with changes: {:?}", changes);
    let start = setup.begin_vm_start(engine_in_use)?;
    let colima = colima_of(start.engine())?;
    stop_vm_of(app_handle, colima.clone()).await?;
    start_vm_of(app_handle, colima, changes).await
}
