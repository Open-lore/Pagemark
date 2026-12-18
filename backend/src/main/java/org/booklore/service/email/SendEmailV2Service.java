package org.booklore.service.email;

import org.booklore.config.security.service.AuthenticationService;
import org.booklore.exception.ApiError;
import org.booklore.model.dto.BookLoreUser;
import org.booklore.model.dto.request.SendBookByEmailRequest;
import org.booklore.model.entity.BookEntity;
import org.booklore.model.entity.BookFileEntity;
import org.booklore.model.entity.EmailProviderV2Entity;
import org.booklore.model.entity.EmailRecipientV2Entity;
import org.booklore.model.entity.UserEmailProviderPreferenceEntity;
import org.booklore.model.websocket.LogNotification;
import org.booklore.model.websocket.Topic;
import org.booklore.repository.BookRepository;
import org.booklore.repository.EmailProviderV2Repository;
import org.booklore.repository.EmailRecipientV2Repository;
import org.booklore.repository.UserEmailProviderPreferenceRepository;
import org.booklore.service.NotificationService;
import org.booklore.service.book.BookAccessService;
import org.booklore.util.FileUtils;
import jakarta.mail.MessagingException;
import jakarta.mail.internet.MimeMessage;
import lombok.AllArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.booklore.model.enums.AuditAction;
import org.booklore.service.audit.AuditService;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Service;

import java.io.File;
import java.io.IOException;
import java.util.Properties;
import java.util.concurrent.Executor;

@Slf4j
@Service
@AllArgsConstructor
public class SendEmailV2Service {

    private final EmailProviderV2Repository emailProviderRepository;
    private final UserEmailProviderPreferenceRepository preferenceRepository;
    private final BookRepository bookRepository;
    private final BookAccessService bookAccessService;
    private final EmailRecipientV2Repository emailRecipientRepository;
    private final NotificationService notificationService;
    private final AuthenticationService authenticationService;
    private final AuditService auditService;
    private final Executor taskExecutor;

    public void emailBookQuick(Long bookId) {
        BookLoreUser user = authenticationService.getAuthenticatedUser();
        BookEntity book = bookRepository.findByIdWithBookFiles(bookId).orElseThrow(() -> ApiError.BOOK_NOT_FOUND.createException(bookId));

        if (!bookAccessService.isAccessible(user, book)) {
            // If the book is not accessible, treat it as not found to reduce the
            // information exposed.
            throw ApiError.BOOK_NOT_FOUND.createException(bookId);
        }

        EmailProviderV2Entity defaultEmailProvider = getDefaultEmailProvider();
        EmailRecipientV2Entity defaultEmailRecipient = emailRecipientRepository.findDefaultEmailRecipientByUserId(user.getId()).orElseThrow(ApiError.DEFAULT_EMAIL_RECIPIENT_NOT_FOUND::createException);
        BookFileEntity bookFile = book.getPrimaryBookFile();
        sendEmailInVirtualThread(defaultEmailProvider, defaultEmailRecipient.getEmail(), book, bookFile);
    }

    public void emailBook(SendBookByEmailRequest request) {
        BookLoreUser user = authenticationService.getAuthenticatedUser();
        BookEntity book = bookRepository.findByIdWithBookFiles(request.getBookId()).orElseThrow(() -> ApiError.BOOK_NOT_FOUND.createException(request.getBookId()));

        if (!bookAccessService.isAccessible(user, book)) {
            // If the book is not accessible, treat it as not found to reduce the
            // information exposed.
            throw ApiError.BOOK_NOT_FOUND.createException(request.getBookId());
        }

        EmailProviderV2Entity emailProvider = emailProviderRepository.findByIdAndUserId(request.getProviderId(), user.getId())
                .orElseGet(() ->
                        emailProviderRepository.findSharedProviderById(request.getProviderId())
                                .orElseThrow(() -> ApiError.EMAIL_PROVIDER_NOT_FOUND.createException(request.getProviderId()))
                );

        EmailRecipientV2Entity emailRecipient = emailRecipientRepository.findByIdAndUserId(request.getRecipientId(), user.getId()).orElseThrow(() -> ApiError.EMAIL_RECIPIENT_NOT_FOUND.createException(request.getRecipientId()));
        BookFileEntity bookFile = resolveBookFile(book, request.getBookFileId());
        sendEmailInVirtualThread(emailProvider, emailRecipient.getEmail(), book, bookFile);
    }

    private void sendEmailInVirtualThread(EmailProviderV2Entity emailProvider, String recipientEmail, BookEntity book, BookFileEntity bookFile) {
        String bookTitle = book.getMetadata().getTitle();
        String logMessage = "Email dispatch initiated for book: " + bookTitle + " to " + recipientEmail;
        notificationService.sendMessage(Topic.LOG, LogNotification.info(logMessage));
        log.info(logMessage);
        taskExecutor.execute(() -> {
            try {
                sendEmail(emailProvider, recipientEmail, book, bookFile);
                auditService.log(AuditAction.BOOK_SENT, "Book", book.getId(), "Sent book: " + bookTitle + " to " + recipientEmail);
                String successMessage = "The book: " + bookTitle + " has been successfully sent to " + recipientEmail;
                notificationService.sendMessage(Topic.LOG, LogNotification.info(successMessage));
                log.info(successMessage);
            } catch (Exception e) {
                String userMessage = "Failed to send book: " + bookTitle + " to " + recipientEmail + ". " + extractUserFriendlyMessage(e);
                notificationService.sendMessage(Topic.LOG, LogNotification.error(userMessage));
                log.error("Email send failed for book '{}' to {}: {}", bookTitle, recipientEmail, e.getMessage(), e);
            }
        });
    }

    private void sendEmail(EmailProviderV2Entity emailProvider, String recipientEmail, BookEntity book, BookFileEntity bookFileEntity) throws MessagingException {
        JavaMailSenderImpl dynamicMailSender = setupMailSender(emailProvider);
        MimeMessage message = dynamicMailSender.createMimeMessage();
        MimeMessageHelper helper = new MimeMessageHelper(message, true);
        helper.setFrom(StringUtils.firstNonEmpty(emailProvider.getFromAddress(), emailProvider.getUsername()));
        helper.setTo(recipientEmail);
        helper.setSubject("Your Book from Grimmory: " + book.getMetadata().getTitle());
        helper.setText(generateEmailBody(book.getMetadata().getTitle()));
        var bookPath = FileUtils.getBookFullPath(book, bookFileEntity);
        if (bookPath == null) {
            throw ApiError.FILE_NOT_FOUND.createException(book.getId());
        }
        File bookFile = bookPath.toFile();
        helper.addAttachment(bookFile.getName(), bookFile);
        dynamicMailSender.send(message);
        log.info("Book sent successfully to {}", recipientEmail);
    }

    private BookFileEntity resolveBookFile(BookEntity book, Long bookFileId) {
        if (bookFileId == null) {
            return book.getPrimaryBookFile();
        }
        return book.getBookFiles().stream()
                .filter(bf -> bf.getId().equals(bookFileId))
                .findFirst()
                .orElseThrow(() -> ApiError.FILE_NOT_FOUND.createException(bookFileId));
    }

    /**
     * Builds a configured {@link JavaMailSenderImpl} for the given provider.
     *
     * <p>Selects the Jakarta Mail property namespace ({@code mail.smtp.} or {@code mail.smtps.})
     * from the resolved {@link ConnectionType} and writes authentication, SSL/STARTTLS,
     * and timeout properties under that prefix so the active transport actually reads them.
     *
     * <p>Package-private to allow same-package unit tests to assert the resulting property map.
     */
    JavaMailSenderImpl setupMailSender(EmailProviderV2Entity emailProvider) {
        JavaMailSenderImpl dynamicMailSender = new JavaMailSenderImpl();
        dynamicMailSender.setHost(emailProvider.getHost());
        dynamicMailSender.setPort(emailProvider.getPort());
        dynamicMailSender.setUsername(emailProvider.getUsername());
        dynamicMailSender.setPassword(emailProvider.getPassword());

        Properties mailProps = dynamicMailSender.getJavaMailProperties();
        ConnectionType connectionType = determineConnectionType(emailProvider);
        // Jakarta Mail's smtp and smtps transports read properties from disjoint namespaces:
        // SMTPTransport reads only mail.smtp.*, SMTPSSLTransport reads only mail.smtps.*.
        // Pick the prefix matching the active transport so auth/ssl/timeout settings apply.
        String prefix = connectionType == ConnectionType.SSL ? "mail.smtps." : "mail.smtp.";
        mailProps.put(prefix + "auth", String.valueOf(emailProvider.isAuth()));
        configureConnectionType(mailProps, connectionType, emailProvider);
        configureTimeouts(mailProps, prefix);

        String debugMode = System.getProperty("mail.debug", "false");
        mailProps.put("mail.debug", debugMode);

        log.info("Email configuration: Host={}, Port={}, Type={}, Timeouts=60s", emailProvider.getHost(), emailProvider.getPort(), connectionType);

        return dynamicMailSender;
    }

    private ConnectionType determineConnectionType(EmailProviderV2Entity emailProvider) {
        if (emailProvider.getPort() == 465) {
            return ConnectionType.SSL;
        } else if (emailProvider.getPort() == 587 && emailProvider.isStartTls()) {
            return ConnectionType.STARTTLS;
        } else if (emailProvider.isStartTls()) {
            return ConnectionType.STARTTLS;
        } else {
            return ConnectionType.PLAIN;
        }
    }

    /**
     * Writes transport-protocol, SSL, and STARTTLS properties for the given connection type.
     *
     * <p>{@code mail.transport.protocol} is namespace-independent (it selects the transport
     * implementation). Each branch writes its remaining keys under the fixed namespace its
     * transport reads from: {@code mail.smtps.*} for SSL, {@code mail.smtp.*} otherwise.
     */
    private void configureConnectionType(Properties mailProps, ConnectionType connectionType, EmailProviderV2Entity emailProvider) {
        switch (connectionType) {
            case SSL -> {
                mailProps.put("mail.transport.protocol", "smtps");
                mailProps.put("mail.smtps.ssl.enable", "true");
                mailProps.put("mail.smtps.ssl.trust", emailProvider.getHost());
                mailProps.put("mail.smtps.starttls.enable", "false");
                mailProps.put("mail.smtps.ssl.protocols", "TLSv1.2 TLSv1.3");
                mailProps.put("mail.smtps.ssl.socketFactory.class", "javax.net.ssl.SSLSocketFactory");
                mailProps.put("mail.smtps.ssl.socketFactory.fallback", "false");
            }
            case STARTTLS -> {
                mailProps.put("mail.transport.protocol", "smtp");
                mailProps.put("mail.smtp.starttls.enable", "true");
                mailProps.put("mail.smtp.starttls.required", "true");
                mailProps.put("mail.smtp.ssl.enable", "false");
            }
            case PLAIN -> {
                mailProps.put("mail.transport.protocol", "smtp");
                mailProps.put("mail.smtp.starttls.enable", "false");
                mailProps.put("mail.smtp.ssl.enable", "false");
            }
        }
    }

    /**
     * Writes connection, socket, and write timeout properties under {@code prefix}.
     *
     * <p>Default is 60s per timeout. JVM operators can override per-transport via
     * {@code -D<prefix>connectiontimeout=...} or fall back to the legacy {@code mail.smtp.*}
     * keys for backward compatibility with deployments that predate transport-aware overrides.
     */
    private void configureTimeouts(Properties mailProps, String prefix) {
        // Prefer transport-namespaced JVM overrides (e.g. -Dmail.smtps.connectiontimeout=...)
        // and fall back to the unprefixed mail.smtp.* form for backward compatibility.
        String connectionTimeout = System.getProperty(prefix + "connectiontimeout",
                System.getProperty("mail.smtp.connectiontimeout", "60000"));
        String socketTimeout = System.getProperty(prefix + "timeout",
                System.getProperty("mail.smtp.timeout", "60000"));
        String writeTimeout = System.getProperty(prefix + "writetimeout",
                System.getProperty("mail.smtp.writetimeout", "60000"));

        mailProps.put(prefix + "connectiontimeout", connectionTimeout);
        mailProps.put(prefix + "timeout", socketTimeout);
        mailProps.put(prefix + "writetimeout", writeTimeout);
    }

    private String generateEmailBody(String bookTitle) {
        return String.format("""
                Hello,
                
                You have received a book from Grimmory. Please find the attached file titled '%s' for your reading pleasure.
                
                Thank you for using Grimmory! Hope you enjoy your book.
                """, bookTitle);
    }

    private EmailProviderV2Entity getDefaultEmailProvider() {
        BookLoreUser user = authenticationService.getAuthenticatedUser();

        Long defaultProviderId = preferenceRepository.findByUserId(user.getId())
                .map(UserEmailProviderPreferenceEntity::getDefaultProviderId)
                .orElseThrow(ApiError.DEFAULT_EMAIL_PROVIDER_NOT_FOUND::createException);

        return emailProviderRepository.findAccessibleProvider(defaultProviderId, user.getId())
                .orElseThrow(ApiError.DEFAULT_EMAIL_PROVIDER_NOT_FOUND::createException);
    }

    private String extractUserFriendlyMessage(Exception e) {
        Throwable cause = e;
        while (cause != null) {
            if (cause instanceof IOException) {
                return "The email provider rejected or dropped the connection during transfer. This often happens when the attachment exceeds the provider's size limit.";
            }
            cause = cause.getCause();
        }
        if (e instanceof MessagingException) {
            return "The email could not be sent due to a mail server error. Please verify your email provider settings.";
        }
        return "An unexpected error occurred: " + e.getMessage();
    }

    private enum ConnectionType {
        SSL,
        STARTTLS,
        PLAIN
    }
}