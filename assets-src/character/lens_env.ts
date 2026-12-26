// 只给 check_lens.ts 用：街区那边的模块一载入就读打包时的地址，单个文件跑时没有，先垫一个。
(import.meta as never as { env: object }).env ??= { BASE_URL: 'http://x/', DEV: false, PROD: true, MODE: 'check' }; export {};
