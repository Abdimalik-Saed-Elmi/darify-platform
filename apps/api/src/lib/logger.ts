import chalk from 'chalk';

type LogLevel = 'info' | 'success' | 'warn' | 'error' | 'debug';

class Logger {
  private formatTime(): string {
    const now = new Date();
    return now.toLocaleTimeString('en-US', { 
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  }

  private formatMessage(level: LogLevel, message: string, ...args: any[]): string {
    const time = chalk.gray(`[${this.formatTime()}]`);
    let prefix: string;
    
    switch (level) {
      case 'success':
        prefix = chalk.green('✓');
        break;
      case 'warn':
        prefix = chalk.yellow('⚠');
        break;
      case 'error':
        prefix = chalk.red('✗');
        break;
      case 'debug':
        prefix = chalk.blue('ℹ');
        break;
      default:
        prefix = chalk.cyan('→');
    }
    
    return `${time} ${prefix} ${message}`;
  }

  info(message: string, ...args: any[]): void {
    console.log(this.formatMessage('info', message), ...args);
  }

  success(message: string, ...args: any[]): void {
    console.log(this.formatMessage('success', message), ...args);
  }

  warn(message: string, ...args: any[]): void {
    console.warn(this.formatMessage('warn', message), ...args);
  }

  error(message: string, ...args: any[]): void {
    console.error(this.formatMessage('error', message), ...args);
  }

  debug(message: string, ...args: any[]): void {
    if (process.env.NODE_ENV === 'development') {
      console.log(this.formatMessage('debug', message), ...args);
    }
  }

  // Specialized loggers
  request(method: string, path: string, status?: number): void {
    const methodColor = 
      method === 'GET' ? chalk.blue :
      method === 'POST' ? chalk.green :
      method === 'PUT' ? chalk.yellow :
      method === 'DELETE' ? chalk.red :
      chalk.white;
    
    const statusColor = 
      status && status >= 200 && status < 300 ? chalk.green :
      status && status >= 300 && status < 400 ? chalk.yellow :
      status && status >= 400 ? chalk.red :
      chalk.gray;
    
    const methodStr = methodColor(method.padEnd(6));
    const pathStr = chalk.cyan(path);
    const statusStr = status ? statusColor(` ${status}`) : '';
    
    console.log(`${this.formatTime()} ${methodStr} ${pathStr}${statusStr}`);
  }

  database(query: string, duration?: number): void {
    const queryStr = chalk.magenta('DB');
    const durationStr = duration ? chalk.gray(` (${duration}ms)`) : '';
    console.log(`${this.formatTime()} ${queryStr} ${chalk.gray(query)}${durationStr}`);
  }

  // Beautiful Prisma query logger
  prismaQuery(params: { model?: string; action?: string; duration?: number }): void {
    const { model, action, duration } = params;
    const time = chalk.gray(`[${this.formatTime()}]`);
    const dbIcon = chalk.magenta('🗄️');
    const modelStr = model ? chalk.cyan(model) : chalk.gray('unknown');
    const actionStr = action ? chalk.yellow(action) : chalk.gray('query');
    const durationStr = duration ? chalk.green(`(${duration}ms)`) : '';
    
    console.log(`${time} ${dbIcon} ${chalk.magenta('Prisma')} ${modelStr}.${actionStr} ${durationStr}`);
  }

  // Parse and format Prisma query logs
  formatPrismaQuery(log: any): void {
    // Prisma query event format: { query: string, params: string, duration: number, target: string }
    const queryStr = log.query || '';
    let model = log.target || 'unknown';
    let action = 'query';
    let duration = log.duration || 0;
    
    // If we have a query string, try to extract model and action from it
    if (queryStr) {
      // Prisma MongoDB queries are in format: db.Model.action([...])
      // Try to extract model name (e.g., db.User.aggregate, db.SATTAApplication.findUnique)
      const modelMatch = queryStr.match(/db\.([A-Za-z][A-Za-z0-9]*)\./);
      if (modelMatch) {
        model = modelMatch[1];
      }
      
      // Try to extract action (aggregate, findMany, findUnique, create, update, delete, etc.)
      const actionMatch = queryStr.match(/db\.\w+\.([a-zA-Z]+)\(/);
      if (actionMatch) {
        action = actionMatch[1];
      }
      
      // For MongoDB, duration is already in milliseconds
      // For other databases, it might be in microseconds, so convert if > 1000
      if (duration > 1000) {
        duration = Math.round(duration / 1000);
      }
    }
    
    // Log beautifully
    this.prismaQuery({ model, action, duration });
  }

  fileUpload(fieldName: string, fileName: string, size: number): void {
    const sizeStr = chalk.gray(`(${(size / 1024).toFixed(2)} KB)`);
    console.log(`${this.formatTime()} ${chalk.blue('📤')} ${chalk.cyan(fieldName)}: ${chalk.white(fileName)} ${sizeStr}`);
  }
}

export const logger = new Logger();
export default logger;

