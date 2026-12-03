import React from 'react';
import {
  Radio,
  Users,
  Mic,
  Square,
  RefreshCw,
  Download,
  Volume2,
  ExternalLink,
} from 'lucide-react';
import {
  DiscordGuildInfo,
  DiscordStatus,
  RecordedDiscordSession,
  VoiceActor,
} from '../../types/studio';
import { formatTimecode } from '../../utils/subtitles';

interface BotConnectionPanelProps {
  status: DiscordStatus | null;
  currentTime: number;
  actors: VoiceActor[];
  guilds: DiscordGuildInfo[];
  activeGuild: DiscordGuildInfo | null;
  loadingGuilds: boolean;
  busyAction: string | null;
  onSelectGuildId: (guildId: string) => void;
  onRefresh: () => void;
  onJoinChannel: (guildId: string, channelId: string) => void;
  onLeaveChannel: () => void;
  onStartSyncedRecord: () => void;
  onStopRecordAndMount: () => void;
  onMountSession: (session: RecordedDiscordSession) => void;
  onLinkActorDiscord: (actorId: string, discordUserId: string) => void;
}

export const BotConnectionPanel: React.FC<BotConnectionPanelProps> = ({
  status,
  currentTime,
  actors,
  guilds,
  activeGuild,
  loadingGuilds,
  busyAction,
  onSelectGuildId,
  onRefresh,
  onJoinChannel,
  onLeaveChannel,
  onStartSyncedRecord,
  onStopRecordAndMount,
  onMountSession,
  onLinkActorDiscord,
}) => (
  <div className="lg:col-span-7 space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="font-display font-semibold text-base text-[#E6EAF2]">
          Discord голосовой канал — многодорожечная запись
        </h2>
        <p className="text-xs text-[#9BA4B5] mt-0.5">
          Каждый участник голосового канала записывается в отдельный синхронизированный WAV-трек
          поверх видео.
        </p>
      </div>
      <button
        type="button"
        onClick={onRefresh}
        className="flex items-center gap-1.5 px-3 py-1.5 bg-[#1B1F28] border border-[#252A35] hover:border-[#323948] text-xs text-[#E6EAF2] rounded transition-colors whitespace-nowrap"
      >
        <RefreshCw className={`w-3.5 h-3.5 ${loadingGuilds ? 'animate-spin' : ''}`} />
        <span>Обновить</span>
      </button>
    </div>

    {!status?.configured ? (
      <div className="p-5 bg-[#14171D] border border-[#252A35] rounded space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h3 className="font-display font-semibold text-sm text-[#E6EAF2]">
              Подключение живого Discord-бота
            </h3>
            <p className="text-xs text-[#9BA4B5] leading-relaxed">
              Чтобы бот автоматически заходил в ваш голосовой канал Discord и разделял голоса друзей
              на отдельные дорожки, добавьте серверный токен бота в панель <strong>Secrets</strong>{' '}
              этого проекта:
            </p>
          </div>
          <span className="text-[11px] font-mono-tabular text-amber-400 whitespace-nowrap">
            Ожидает токен
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs border-t border-[#252A35] pt-4">
          <div className="space-y-1">
            <div className="font-semibold text-[#E6EAF2]">01. Создайте приложение</div>
            <p className="text-[#9BA4B5] leading-relaxed">
              Откройте Discord Developer Portal, создайте бота и включите <em>Server Members</em> в
              разделе Bot.
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-semibold text-[#E6EAF2]">02. Добавьте Secrets</div>
            <p className="text-[#9BA4B5] leading-relaxed">
              Задайте <code className="font-mono-tabular text-amber-300">DISCORD_BOT_TOKEN</code> и{' '}
              <code className="font-mono-tabular text-amber-300">DISCORD_CLIENT_ID</code> в Secrets.
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-semibold text-[#E6EAF2]">03. Запишите компанию</div>
            <p className="text-[#9BA4B5] leading-relaxed">
              Пригласите бота на сервер, выберите голосовой канал и нажмите «Запись» — каждый голос
              ляжет на свою дорожку.
            </p>
          </div>
        </div>

        <div className="pt-2 border-t border-[#252A35] flex flex-wrap items-center justify-between gap-2 text-xs text-[#9BA4B5]">
          <span>
            Уже записали голоса в Discord через Craig Bot или OBS? Загрузите их справа прямо сейчас.
          </span>
          <a
            href="https://discord.com/developers/applications"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-amber-400 hover:text-amber-300 whitespace-nowrap"
          >
            <span>Discord Developer Portal</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    ) : (
      <div className="p-5 bg-[#14171D] border border-[#252A35] rounded space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#252A35]">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#E6EAF2]">
              <Radio
                className={`w-4 h-4 ${status.botReady ? 'text-emerald-400' : 'text-amber-400'}`}
              />
              <span>{status.botTag || 'Подключение бота...'}</span>
            </div>
            <div className="text-[11px] text-[#9BA4B5]">
              {status.botError
                ? `Ошибка: ${status.botError}`
                : status.connectedChannelName
                  ? `В канале: ${status.connectedChannelName}`
                  : 'Готов к подключению в голосовой канал'}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {status.inviteUrl && (
              <a
                href={status.inviteUrl}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[#1B1F28] border border-[#323948] text-xs text-[#E6EAF2] hover:border-amber-500 rounded whitespace-nowrap"
              >
                <span>Пригласить бота</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            {status.connectedChannelId && (
              <button
                type="button"
                onClick={onLeaveChannel}
                disabled={busyAction === 'leave'}
                className="px-3 py-1.5 bg-[#1B1F28] border border-red-500/40 text-xs text-red-400 hover:bg-red-500/10 rounded whitespace-nowrap"
              >
                Отключить бота
              </button>
            )}
          </div>
        </div>

        {/* Guild & Voice Channel Selector */}
        {guilds.length === 0 ? (
          <p className="text-xs text-[#9BA4B5]">
            Бот ещё не добавлен ни на один Discord-сервер. Нажмите «Пригласить бота», выберите
            сервер друзей и нажмите «Обновить».
          </p>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <label className="text-xs text-[#9BA4B5] whitespace-nowrap">Сервер:</label>
              <select
                value={activeGuild?.id || ''}
                onChange={(e) => onSelectGuildId(e.target.value)}
                className="flex-1 bg-[#0D0F13] border border-[#323948] rounded px-3 py-1.5 text-xs text-[#E6EAF2] focus:outline-none focus:border-amber-500"
              >
                {guilds.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} (голосовых каналов: {g.voiceChannels.length})
                  </option>
                ))}
              </select>
            </div>

            {activeGuild && (
              <div className="border border-[#252A35] rounded divide-y divide-[#252A35]/70 bg-[#0D0F13]">
                {activeGuild.voiceChannels.map((ch) => {
                  const isConnected = status.connectedChannelId === ch.id;
                  return (
                    <div
                      key={ch.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#E6EAF2] flex items-center gap-2">
                          <Volume2 className="w-3.5 h-3.5 text-[#6C7486]" />
                          <span className="truncate">{ch.name}</span>
                          <span className="font-mono-tabular text-[11px] text-[#6C7486]">
                            ({ch.memberCount} уч.)
                          </span>
                        </div>
                        {ch.members.length > 0 && (
                          <div className="text-[11px] text-[#9BA4B5] mt-0.5 truncate">
                            {ch.members.map((m) => m.displayName).join(', ')}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={busyAction === ch.id || isConnected}
                        onClick={() => onJoinChannel(activeGuild.id, ch.id)}
                        className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap transition-colors ${
                          isConnected
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/40'
                            : 'bg-[#1B1F28] text-[#E6EAF2] border border-[#323948] hover:border-amber-500'
                        }`}
                      >
                        {isConnected ? 'Подключён' : 'Подключить бота'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Active Channel Participants & Synchronized Recording Controls */}
        {status.connectedChannelId && (
          <div className="pt-4 border-t border-[#252A35] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-[#E6EAF2] font-semibold">
                <Users className="w-4 h-4 text-amber-400" />
                <span>Участники в канале ({status.participants.length})</span>
              </div>

              {!status.recording ? (
                <button
                  type="button"
                  onClick={onStartSyncedRecord}
                  className="flex items-center gap-2 px-4 py-2 bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold rounded transition-colors whitespace-nowrap"
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span>Начать запись с {formatTimecode(currentTime)}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onStopRecordAndMount}
                  className="flex items-center gap-2 px-4 py-2 bg-amber-500 hover:bg-amber-400 text-[#0D0F13] text-xs font-semibold rounded transition-colors whitespace-nowrap"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Остановить и добавить дорожки на таймлайн</span>
                </button>
              )}
            </div>

            {status.participants.length === 0 ? (
              <p className="text-xs text-[#6C7486]">
                Зайдите с друзьями в канал «{status.connectedChannelName}» в Discord — они появятся
                здесь автоматически.
              </p>
            ) : (
              <div className="border border-[#252A35] rounded divide-y divide-[#252A35]/70 bg-[#0D0F13]">
                {status.participants.map((p) => {
                  const linkedActor = actors.find((a) => a.discordUserId === p.userId);
                  return (
                    <div
                      key={p.userId}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {p.avatarUrl && (
                          <img
                            src={p.avatarUrl}
                            alt={p.displayName}
                            referrerPolicy="no-referrer"
                            className={`w-7 h-7 rounded-full object-cover border ${
                              p.isSpeaking ? 'border-emerald-400' : 'border-[#323948]'
                            }`}
                          />
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[#E6EAF2] truncate">
                            {p.displayName}
                          </div>
                          <div
                            className={`text-[11px] ${
                              p.isSpeaking ? 'text-emerald-400' : 'text-[#6C7486]'
                            }`}
                          >
                            {p.isSpeaking ? 'Говорит сейчас' : 'Ожидание речи'}
                          </div>
                        </div>
                      </div>

                      <select
                        value={linkedActor?.id || ''}
                        onChange={(e) => {
                          if (e.target.value) onLinkActorDiscord(e.target.value, p.userId);
                        }}
                        className="bg-[#14171D] border border-[#323948] rounded px-2.5 py-1 text-xs text-[#E6EAF2] focus:outline-none focus:border-amber-500"
                      >
                        <option value="">Привязать к актёру...</option>
                        {actors.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Recorded Discord Sessions Ready on Server */}
        {status.sessions.length > 0 && (
          <div className="pt-4 border-t border-[#252A35] space-y-2.5">
            <h4 className="text-xs font-semibold text-[#E6EAF2]">
              Записанные сессии Discord ({status.sessions.length})
            </h4>
            <div className="border border-[#252A35] rounded divide-y divide-[#252A35]/70 bg-[#0D0F13]">
              {status.sessions.map((sess) => (
                <div key={sess.sessionId} className="p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-medium text-[#E6EAF2]">{sess.channelName}</span>
                      <span className="text-[#6C7486] mx-1.5">·</span>
                      <span className="font-mono-tabular text-[#9BA4B5]">
                        старт {formatTimecode(sess.videoStartTime)} · {sess.durationSec} с · дорожек:{' '}
                        {sess.tracks.length}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onMountSession(sess)}
                      className="px-2.5 py-1 bg-amber-500 text-[#0D0F13] font-semibold text-[11px] rounded hover:bg-amber-400 whitespace-nowrap"
                    >
                      На таймлайн
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {sess.tracks.map((tr) => (
                      <a
                        key={tr.userId}
                        href={tr.downloadUrl}
                        download={`${tr.displayName}.wav`}
                        className="inline-flex items-center gap-1 text-[11px] text-[#9BA4B5] hover:text-amber-300"
                      >
                        <Download className="w-3 h-3" />
                        <span>{tr.displayName}.wav</span>
                      </a>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    )}
  </div>
);
