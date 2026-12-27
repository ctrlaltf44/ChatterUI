export enum SamplerID {
    TEMPERATURE = 'temp',
    MIN_P = 'min_p',
    TOP_K = 'top_k',
    TOP_A = 'top_a',
    TOP_P = 'top_p',
    SINGLE_LINE = 'single_line',
    SEED = 'seed',
    TAIL_FREE_SAMPLING = 'tfs',
    EPSILON_CUTOFF = 'epsilon_cutoff',
    ETA_CUTOFF = 'eta_cutoff',
    TYPICAL = 'typical',
    REPETITION_PENALTY = 'rep_pen',
    REPETITION_PENALTY_RANGE = 'rep_pen_range',
    REPETITION_PENALTY_SLOPE = 'rep_pen_slope',
    NO_REPEAT_NGRAM_SIZE = 'no_repeat_ngram_size',
    PENALTY_ALPHA = 'penalty_alpha',
    NUM_BEAMS = 'num_beams',
    LENGTH_PENALTY = 'length_penalty',
    MIN_LENGTH = 'min_length',
    ENCODER_REPETITION_PENALTY = 'encoder_rep_pen',
    FREQUENCY_PENALTY = 'freq_pen',
    PRESENCE_PENALTY = 'presence_pen',
    DO_SAMPLE = 'do_sample',
    EARLY_STOPPING = 'early_stopping',
    ADD_BOS_TOKEN = 'add_bos_token',
    BAN_EOS_TOKEN = 'ban_eos_token',
    SKIP_SPECIAL_TOKENS = 'skip_special_tokens',
    STREAMING = 'streaming',
    MIROSTAT_MODE = 'mirostat_mode',
    MIROSTAT_TAU = 'mirostat_tau',
    MIROSTAT_ETA = 'mirostat_eta',
    GUIDANCE_SCALE = 'guidance_scale',
    NEGATIVE_PROMPT = 'negative_prompt',
    GRAMMAR_STRING = 'grammar_string',
    BANNED_TOKENS = 'banned_tokens',
    CONTEXT_LENGTH = 'max_length',
    GENERATED_LENGTH = 'genamt',
    DYNATEMP_RANGE = 'dynatemp_range',
    SMOOTHING_FACTOR = 'smoothing_factor',
    SMOOTH_STREAMING = 'smooth_streaming',
    DRY_MULTIPLIER = 'dry_multiplier',
    DRY_BASE = 'dry_base',
    DRY_ALLOWED_LENGTH = 'dry_allowed_length',
    DRY_SEQUENCE_BREAK = 'dry_sequence_break',
    DRY_PENALTY_LAST_N = 'dry_penalty_last_n',
    XTC_THRESHOLD = 'xtc_threshold',
    XTC_PROBABILITY = 'xtc_probability',
    KEEP_ALIVE_DURATION = 'keep_alive_duration',

    // Reasoning API
    // This is mostly for OpenRouter compatibility:
    // https://openrouter.ai/docs/api-reference/chat-completion

    REASONING_EFFORT = 'reasoning_effort',
    REASONING_MAX_TOKENS = 'reasoning_max_tokens',
    REASONING_EXCLUDE = 'reasoning_exclude',

    ENABLE_THINKING = 'enable_thinking',

    // KoboldCPP specific
    NSIGMA = 'nsigma',
    DYNATEMP_EXPONENT = 'dynatemp_exponent',
    SMOOTHING_CURVE = 'smoothing_curve',
    ADAPTIVE_TARGET = 'adaptive_target',
    ADAPTIVE_DECAY = 'adaptive_decay',
    CUSTOM_TOKEN_BANS = 'custom_token_bans',
    LOGIT_BIAS = 'logit_bias',
    SAMPLER_ORDER = 'sampler_order',
    MEMORY = 'memory',
    TRIM_STOP = 'trim_stop',
    RENDER_SPECIAL = 'render_special',
    BYPASS_EOS = 'bypass_eos',
    GRAMMAR_RETAIN_STATE = 'grammar_retain_state',
}

type InputType = 'slider' | 'textinput' | 'checkbox' | 'custom' | 'split' | 'selector'

type SamplerStringItem = { type: 'string'; default: string }

type SamplerObjectItem = { type: 'object'; default: object }

type SamplerBooleanItem = { type: 'boolean'; default: boolean }

type SamplerStringSelector<T extends readonly string[]> = {
    type: 'selector_string'
    values: T
    default: T[number]
}

type SamplerNumberItem = {
    type: 'integer' | 'float'
    default: number
    min: number
    max: number
    step: number
    precision?: number
}

type SamplerStringArray = {
    type: 'string_array'
    default: string
    splitToken: string
}

type SamplerItemValues =
    | SamplerStringItem
    | SamplerBooleanItem
    | SamplerNumberItem
    | SamplerObjectItem
    | SamplerStringArray
    | SamplerStringSelector<readonly string[]>

export type SamplerItem = {
    internalID: SamplerID
    friendlyName: string
    inputType: InputType
    macro: string
    values: SamplerItemValues
}

function defineSamplers<T extends { [K in SamplerID]: SamplerItem }>(obj: T): T {
    return obj
}

export const Samplers = {
    /*Default Sampler definitions here*/

    [SamplerID.CONTEXT_LENGTH]: {
        internalID: SamplerID.CONTEXT_LENGTH,
        friendlyName: 'Max Context',
        inputType: 'slider',
        macro: '{{max_context_length}}',
        values: {
            type: 'integer',
            min: 1024,
            max: 128000,
            default: 8192,
            step: 16,
            precision: 0,
        },
    },
    [SamplerID.STREAMING]: {
        internalID: SamplerID.STREAMING,
        friendlyName: 'Streaming',
        inputType: 'checkbox',
        macro: '{{stream}}',
        values: {
            type: 'boolean',
            default: true,
        },
    },
    [SamplerID.GENERATED_LENGTH]: {
        internalID: SamplerID.GENERATED_LENGTH,
        friendlyName: 'Generated Tokens',
        inputType: 'slider',
        macro: '{{generted_length}}',
        values: {
            type: 'integer',
            min: 16,
            max: 32768,
            default: 256,
            step: 1,
            precision: 0,
        },
    },
    [SamplerID.TEMPERATURE]: {
        internalID: SamplerID.TEMPERATURE,
        friendlyName: 'Temperature',
        inputType: 'slider',
        macro: '{{temp}}',
        values: {
            type: 'float',
            min: 0.01,
            max: 3,
            default: 1,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.DYNATEMP_RANGE]: {
        internalID: SamplerID.DYNATEMP_RANGE,
        friendlyName: 'Dynamic Temperature Range',
        inputType: 'slider',
        macro: '{{dynatemp_range}}',
        values: {
            type: 'float',
            min: 0.01,
            max: 10,
            default: 1,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.MIN_P]: {
        internalID: SamplerID.MIN_P,
        friendlyName: 'Min P',
        inputType: 'slider',
        macro: '{{min_p}}',
        values: {
            type: 'float',
            min: 0,
            max: 1,
            default: 0,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.XTC_PROBABILITY]: {
        internalID: SamplerID.XTC_PROBABILITY,
        friendlyName: 'XTC Probability',
        inputType: 'slider',
        macro: '{{xtc_p}}',
        values: {
            type: 'float',
            min: 0,
            max: 1,
            default: 0,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.XTC_THRESHOLD]: {
        internalID: SamplerID.XTC_THRESHOLD,
        friendlyName: 'XTC Threshold',
        inputType: 'slider',
        macro: '{{xtc_t}}',
        values: {
            type: 'float',
            min: 0,
            max: 1,
            default: 0,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.TOP_P]: {
        internalID: SamplerID.TOP_P,
        friendlyName: 'Top P',
        inputType: 'slider',
        macro: '{{top_p}}',
        values: {
            type: 'float',
            min: 0,
            max: 1,
            default: 1,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.TOP_A]: {
        internalID: SamplerID.TOP_A,
        friendlyName: 'Top A',
        inputType: 'slider',
        macro: '{{top_a}}',
        values: {
            type: 'float',
            min: 0,
            max: 1,
            default: 0,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.TOP_K]: {
        internalID: SamplerID.TOP_K,
        friendlyName: 'Top K',
        inputType: 'slider',
        macro: '{{top_k}}',
        values: {
            type: 'integer',
            min: 0,
            max: 200,
            default: 100,
            step: 1,
            precision: 0,
        },
    },
    [SamplerID.REPETITION_PENALTY]: {
        internalID: SamplerID.REPETITION_PENALTY,
        friendlyName: 'Repetition Penalty',
        inputType: 'slider',
        macro: '{{rep_pen}}',
        values: {
            type: 'float',
            min: 1,
            max: 1.5,
            default: 1,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.REPETITION_PENALTY_RANGE]: {
        internalID: SamplerID.REPETITION_PENALTY_RANGE,
        friendlyName: 'Repetition Penalty Range',
        inputType: 'slider',
        macro: '{{rep_pen_range}}',
        values: {
            type: 'integer',
            min: 1,
            max: 4096,
            default: 1,
            step: 1,
            precision: 0,
        },
    },
    [SamplerID.REPETITION_PENALTY_SLOPE]: {
        internalID: SamplerID.REPETITION_PENALTY_SLOPE,
        friendlyName: 'Repetition Penalty Slope',
        inputType: 'slider',
        macro: '{{rep_pen_slope}}',
        values: {
            type: 'float',
            min: 1,
            max: 10,
            default: 1,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.ENCODER_REPETITION_PENALTY]: {
        internalID: SamplerID.ENCODER_REPETITION_PENALTY,
        friendlyName: 'Encoder Repetition Penalty',
        inputType: 'slider',
        macro: '{{enc_rep_pen}}',
        values: {
            type: 'float',
            min: 0.8,
            max: 1.5,
            default: 1,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.FREQUENCY_PENALTY]: {
        internalID: SamplerID.FREQUENCY_PENALTY,
        friendlyName: 'Frequency Penalty',
        inputType: 'slider',
        macro: '{{freq_pen}}',
        values: {
            type: 'float',
            min: -2,
            max: 2,
            default: 0,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.PRESENCE_PENALTY]: {
        internalID: SamplerID.PRESENCE_PENALTY,
        friendlyName: 'Presence Penalty',
        inputType: 'slider',
        macro: '{{pres_pen}}',
        values: {
            type: 'float',
            min: -2,
            max: 2,
            default: 0,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.NO_REPEAT_NGRAM_SIZE]: {
        internalID: SamplerID.NO_REPEAT_NGRAM_SIZE,
        friendlyName: 'No Repeat Ngram Size',
        inputType: 'slider',
        macro: '{{nrepeat_ngram_size}}',
        values: {
            type: 'integer',
            min: 0,
            max: 20,
            default: 0,
            step: 1,
            precision: 0,
        },
    },
    [SamplerID.MIN_LENGTH]: {
        internalID: SamplerID.MIN_LENGTH,
        friendlyName: 'Minimum Length',
        inputType: 'slider',
        macro: '{{min_length}}',
        values: {
            type: 'integer',
            min: 0,
            max: 2048,
            default: 0,
            step: 1,
            precision: 0,
        },
    },
    [SamplerID.SMOOTHING_FACTOR]: {
        internalID: SamplerID.SMOOTHING_FACTOR,
        friendlyName: 'Smoothing Factor',
        inputType: 'slider',
        macro: '{{smooth_factor}}',
        values: {
            type: 'float',
            min: 0,
            max: 10,
            default: 0,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.SMOOTH_STREAMING]: {
        internalID: SamplerID.SMOOTH_STREAMING,
        friendlyName: 'Smooth Streaming',
        inputType: 'slider',
        macro: '{{smooth_streaming}}',
        values: {
            type: 'float',
            min: 0,
            max: 10,
            default: 0,
            step: 0.1,
            precision: 1,
        },
    },
    [SamplerID.TYPICAL]: {
        internalID: SamplerID.TYPICAL,
        friendlyName: 'Typical Sampling',
        inputType: 'slider',
        macro: '{{typ}}',
        values: {
            type: 'float',
            min: 0,
            max: 1,
            default: 1,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.TAIL_FREE_SAMPLING]: {
        internalID: SamplerID.TAIL_FREE_SAMPLING,
        friendlyName: 'Tail-Free Sampling',
        inputType: 'slider',
        macro: '{{tfs}}',
        values: {
            type: 'float',
            min: 0,
            max: 1,
            default: 1,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.EPSILON_CUTOFF]: {
        internalID: SamplerID.EPSILON_CUTOFF,
        friendlyName: 'Epsilon Cutoff',
        inputType: 'slider',
        macro: '{{eps_cutoff}}',
        values: {
            type: 'float',
            min: 0,
            max: 9,
            default: 0,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.ETA_CUTOFF]: {
        internalID: SamplerID.ETA_CUTOFF,
        friendlyName: 'Eta Cutoff',
        inputType: 'slider',
        macro: '{{eta_cutoff}}',
        values: {
            type: 'float',
            min: 0,
            max: 20,
            default: 0,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.MIROSTAT_MODE]: {
        internalID: SamplerID.MIROSTAT_MODE,
        friendlyName: 'Mirostat Mode',
        inputType: 'slider',
        macro: '{{miro_mode}}',
        values: {
            type: 'integer',
            min: 0,
            max: 2,
            default: 0,
            step: 1,
            precision: 0,
        },
    },
    [SamplerID.MIROSTAT_TAU]: {
        internalID: SamplerID.MIROSTAT_TAU,
        friendlyName: 'Mirostat Tau',
        inputType: 'slider',
        macro: '{{miro_tau}}',
        values: {
            type: 'float',
            min: 0,
            max: 20,
            default: 0,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.MIROSTAT_ETA]: {
        internalID: SamplerID.MIROSTAT_ETA,
        friendlyName: 'Mirostat Eta',
        inputType: 'slider',
        macro: '{{miro_eta}}',
        values: {
            type: 'float',
            min: 0,
            max: 1,
            default: 0,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.REASONING_EXCLUDE]: {
        internalID: SamplerID.REASONING_EXCLUDE,
        friendlyName: 'Exclude Reasoning',
        inputType: 'checkbox',
        macro: '{{exclude_reasoning}}',
        values: {
            type: 'boolean',
            default: false,
        },
    },
    [SamplerID.BAN_EOS_TOKEN]: {
        internalID: SamplerID.BAN_EOS_TOKEN,
        friendlyName: 'Ban EOS tokens',
        inputType: 'checkbox',
        macro: '{{ban_eos}}',
        values: {
            type: 'boolean',
            default: false,
        },
    },
    [SamplerID.ADD_BOS_TOKEN]: {
        internalID: SamplerID.ADD_BOS_TOKEN,
        friendlyName: 'Add BOS Token',
        inputType: 'checkbox',
        macro: '{{add_bos}}',
        values: {
            type: 'boolean',
            default: true,
        },
    },
    [SamplerID.DO_SAMPLE]: {
        internalID: SamplerID.DO_SAMPLE,
        friendlyName: 'Do Sample',
        inputType: 'checkbox',
        macro: '{{do_sample}}',
        values: {
            type: 'boolean',
            default: false,
        },
    },
    [SamplerID.SKIP_SPECIAL_TOKENS]: {
        internalID: SamplerID.SKIP_SPECIAL_TOKENS,
        friendlyName: 'Skip Special Token',
        inputType: 'checkbox',
        macro: '{{skip_special}}',
        values: {
            type: 'boolean',
            default: false,
        },
    },
    [SamplerID.SINGLE_LINE]: {
        internalID: SamplerID.SINGLE_LINE,
        friendlyName: 'Single Line',
        inputType: 'checkbox',
        macro: '{{single_line}}',
        values: {
            type: 'boolean',
            default: false,
        },
    },
    [SamplerID.GRAMMAR_STRING]: {
        internalID: SamplerID.GRAMMAR_STRING,
        friendlyName: 'Grammar',
        inputType: 'textinput',
        macro: '{{grammar}}',
        values: {
            type: 'string',
            default: '',
        },
    },
    [SamplerID.SEED]: {
        internalID: SamplerID.SEED,
        friendlyName: 'Seed',
        inputType: 'slider',
        macro: '{{seed}}',
        values: {
            type: 'integer',
            default: -1,
            min: -1,
            max: 100000,
            step: 1,
            precision: 0,
        },
    },
    [SamplerID.KEEP_ALIVE_DURATION]: {
        internalID: SamplerID.KEEP_ALIVE_DURATION,
        friendlyName: 'Keep Alive Duration',
        inputType: 'slider',
        macro: '{{keep_alive_duration}}',
        values: {
            type: 'integer',
            default: 5,
            min: -1,
            max: 14400,
            step: 1,
            precision: 0,
        },
    },
    // THIS MAY BE AN ARRAY OBJECT
    [SamplerID.BANNED_TOKENS]: {
        internalID: SamplerID.BANNED_TOKENS,
        friendlyName: 'Banned Phrases (one per line)',
        inputType: 'textinput',
        macro: '{{banned_tokens}}',
        values: {
            type: 'string',
            default: '',
        },
    },
    [SamplerID.GUIDANCE_SCALE]: {
        internalID: SamplerID.GUIDANCE_SCALE,
        friendlyName: 'CFG Scale',
        inputType: 'slider',
        macro: '{{guidance_scale}}',
        values: {
            type: 'float',
            min: 0,
            max: 4,
            default: 1,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.NEGATIVE_PROMPT]: {
        internalID: SamplerID.NEGATIVE_PROMPT,
        friendlyName: 'Negative Prompt',
        inputType: 'textinput',
        macro: '{{negative_prompt}}',
        values: {
            type: 'string',
            default: '',
        },
    },
    [SamplerID.NUM_BEAMS]: {
        internalID: SamplerID.NUM_BEAMS,
        friendlyName: 'Number of Beams',
        inputType: 'slider',
        macro: '{{num_beams}}',
        values: {
            type: 'integer',
            min: 1,
            max: 20,
            default: 1,
            step: 1,
            precision: 0,
        },
    },
    [SamplerID.EARLY_STOPPING]: {
        internalID: SamplerID.EARLY_STOPPING,
        friendlyName: 'Early Stopping',
        inputType: 'checkbox',
        macro: '{{early_stopping}}',
        values: {
            type: 'boolean',
            default: false,
        },
    },
    [SamplerID.LENGTH_PENALTY]: {
        internalID: SamplerID.LENGTH_PENALTY,
        friendlyName: 'Length Penalty',
        inputType: 'slider',
        macro: '{{length_pen}}',
        values: {
            type: 'float',
            min: -5,
            max: 5,
            default: 0,
            step: 0.1,
            precision: 1,
        },
    },
    [SamplerID.PENALTY_ALPHA]: {
        internalID: SamplerID.PENALTY_ALPHA,
        friendlyName: 'Penalty Alpha',
        inputType: 'slider',
        macro: '{{alpha_pen}}',
        values: {
            type: 'float',
            min: 0,
            max: 5,
            default: 0,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.DRY_MULTIPLIER]: {
        internalID: SamplerID.DRY_MULTIPLIER,
        friendlyName: 'Dry Multiplier',
        inputType: 'slider',
        macro: '{{dry_mult}}',
        values: {
            type: 'float',
            min: 0,
            max: 10,
            default: 0,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.DRY_BASE]: {
        internalID: SamplerID.DRY_BASE,
        friendlyName: 'Dry Base',
        inputType: 'slider',
        macro: '{{dry_base}}',
        values: {
            type: 'float',
            min: 0,
            max: 10,
            default: 0,
            step: 0.01,
            precision: 2,
        },
    },
    [SamplerID.DRY_ALLOWED_LENGTH]: {
        internalID: SamplerID.DRY_ALLOWED_LENGTH,
        friendlyName: 'Dry Allowed Length',
        inputType: 'slider',
        macro: '{{dry_length}}',
        values: {
            type: 'integer',
            min: 0,
            max: 8196,
            default: 0,
            step: 1,
            precision: 0,
        },
    },
    [SamplerID.DRY_SEQUENCE_BREAK]: {
        internalID: SamplerID.DRY_SEQUENCE_BREAK,
        friendlyName: 'Dry Sequence Break',
        inputType: 'textinput',
        macro: '{{dry_break}}',
        values: {
            type: 'string',
            default: '',
        },
    },
    [SamplerID.DRY_PENALTY_LAST_N]: {
        internalID: SamplerID.DRY_PENALTY_LAST_N,
        friendlyName: 'Dry Penalty Last N',
        inputType: 'slider',
        macro: '{{dry_penalty_last_n}}',
        values: {
            type: 'integer',
            min: -1,
            max: 8196,
            default: 0,
            step: 1,
            precision: 1,
        },
    },
    [SamplerID.REASONING_EFFORT]: {
        internalID: SamplerID.REASONING_EFFORT,
        friendlyName: 'Reasoning Effort',
        inputType: 'selector',
        macro: '{{reasoning_effort}}',
        values: {
            type: 'selector_string',
            default: 'disabled',
            values: ['disabled', 'low', 'medium', 'high'],
        },
    },

    [SamplerID.REASONING_MAX_TOKENS]: {
        internalID: SamplerID.REASONING_MAX_TOKENS,
        friendlyName: 'Reasoning Tokens',
        inputType: 'slider',
        macro: '{{reasoning_tokens}}',
        values: {
            type: 'integer',
            min: 0,
            max: 16000,
            default: 0,
            step: 1,
            precision: 0,
        },
    },
    [SamplerID.ENABLE_THINKING]: {
        internalID: SamplerID.ENABLE_THINKING,
        friendlyName: 'Enable Thinking',
        inputType: 'checkbox',
        macro: '{{enable_thinking}}',
        values: {
            type: 'boolean',
            default: true,
        },
    },
    [SamplerID.NSIGMA]: {
        internalID: SamplerID.NSIGMA,
        friendlyName: 'Top N-Sigma',
        inputType: 'slider',
        macro: '{{nsigma}}',
        values: { type: 'float', min: 0, max: 5, default: 0, step: 0.01, precision: 2 },
    },
    [SamplerID.DYNATEMP_EXPONENT]: {
        internalID: SamplerID.DYNATEMP_EXPONENT,
        friendlyName: 'Dynatemp Exponent',
        inputType: 'slider',
        macro: '{{dynatemp_exponent}}',
        values: { type: 'float', min: 0.01, max: 5, default: 1, step: 0.01, precision: 2 },
    },
    [SamplerID.SMOOTHING_CURVE]: {
        internalID: SamplerID.SMOOTHING_CURVE,
        friendlyName: 'Smoothing Curve',
        inputType: 'slider',
        macro: '{{smoothing_curve}}',
        values: { type: 'float', min: 1, max: 10, default: 1, step: 0.01, precision: 2 },
    },
    [SamplerID.ADAPTIVE_TARGET]: {
        internalID: SamplerID.ADAPTIVE_TARGET,
        friendlyName: 'Adaptive-P Target (-1 = off)',
        inputType: 'slider',
        macro: '{{adaptive_target}}',
        values: { type: 'float', min: -1, max: 1, default: -1, step: 0.01, precision: 2 },
    },
    [SamplerID.ADAPTIVE_DECAY]: {
        internalID: SamplerID.ADAPTIVE_DECAY,
        friendlyName: 'Adaptive-P Decay',
        inputType: 'slider',
        macro: '{{adaptive_decay}}',
        values: { type: 'float', min: 0.01, max: 0.99, default: 0.9, step: 0.01, precision: 2 },
    },
    [SamplerID.CUSTOM_TOKEN_BANS]: {
        internalID: SamplerID.CUSTOM_TOKEN_BANS,
        friendlyName: 'Banned Token IDs (comma separated)',
        inputType: 'textinput',
        macro: '{{custom_token_bans}}',
        values: { type: 'string', default: '' },
    },
    [SamplerID.LOGIT_BIAS]: {
        internalID: SamplerID.LOGIT_BIAS,
        friendlyName: 'Logit Bias (JSON, e.g. {"1234": -100})',
        inputType: 'textinput',
        macro: '{{logit_bias}}',
        values: { type: 'string', default: '' },
    },
    [SamplerID.SAMPLER_ORDER]: {
        internalID: SamplerID.SAMPLER_ORDER,
        friendlyName: 'Sampler Order (e.g. 6,0,1,3,4,2,5)',
        inputType: 'textinput',
        macro: '{{sampler_order}}',
        values: { type: 'string', default: '' },
    },
    [SamplerID.MEMORY]: {
        internalID: SamplerID.MEMORY,
        friendlyName: 'Memory (always prepended)',
        inputType: 'textinput',
        macro: '{{memory}}',
        values: { type: 'string', default: '' },
    },
    [SamplerID.TRIM_STOP]: {
        internalID: SamplerID.TRIM_STOP,
        friendlyName: 'Trim Stop Sequences',
        inputType: 'checkbox',
        macro: '{{trim_stop}}',
        values: { type: 'boolean', default: true },
    },
    [SamplerID.RENDER_SPECIAL]: {
        internalID: SamplerID.RENDER_SPECIAL,
        friendlyName: 'Render Special Tokens',
        inputType: 'checkbox',
        macro: '{{render_special}}',
        values: { type: 'boolean', default: false },
    },
    [SamplerID.BYPASS_EOS]: {
        internalID: SamplerID.BYPASS_EOS,
        friendlyName: 'Bypass EOS (generate past EOS)',
        inputType: 'checkbox',
        macro: '{{bypass_eos}}',
        values: { type: 'boolean', default: false },
    },
    [SamplerID.GRAMMAR_RETAIN_STATE]: {
        internalID: SamplerID.GRAMMAR_RETAIN_STATE,
        friendlyName: 'Retain Grammar State',
        inputType: 'checkbox',
        macro: '{{grammar_retain_state}}',
        values: { type: 'boolean', default: false },
    },
} as const

// this is just to typecheck if Samplers contains all SamplerID's
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const dummy = () => {
    defineSamplers(Samplers)
}

type ValueType<V extends SamplerItemValues> =
    V extends SamplerStringSelector<infer T>
        ? T[number]
        : V extends SamplerStringItem
          ? string
          : V extends SamplerObjectItem
            ? object
            : V extends SamplerNumberItem
              ? number
              : boolean

type SamplerValueMap = {
    [ID in keyof typeof Samplers]: ValueType<(typeof Samplers)[ID]['values']>
}

export type SamplerConfigData = {
    -readonly [ID in keyof SamplerValueMap]: SamplerValueMap[ID]
}

export const createMarkdownRows = () => {
    const items: any = []
    Object.entries(Samplers).map(([k, v]) => {
        items.push('|' + v.friendlyName + '|' + v.internalID + '|' + v.macro + '|')
    })
    const out = items.join('\n')
    console.log(out)
}

export const defaultSamplerConfig = (Object.keys(Samplers) as SamplerID[])
    .map((key) => ({ id: key, value: Samplers[key].values.default }))
    .reduce((a, b) => (a = { ...a, [b.id]: b.value }), {}) as SamplerConfigData
